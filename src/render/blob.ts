/** The hero: a ring of springs wrapped around the physics point, with a very expressive face. */
import { TAU, angDiff, clamp, damp, lerp } from '../core/math.ts';
import { HATS } from '../game/goods.ts';
import type { Skin } from '../game/goods.ts';
import { R } from '../game/sim.ts';
import { mixHex, rgba as ink, shade } from './gl.ts';
import type { GL } from './gl.ts';

export const hsv = (h: number) => {
  const f = (n: number) => { const k = (n + h * 6) % 6; return Math.round(255 * (1 - 0.72 * Math.max(0, Math.min(k, 4 - k, 1)))); };
  return (f(5) << 16) | (f(3) << 8) | f(1);
};
export function skinColors(s: Skin, t: number): [number, number] {
  if (s.fx === 'rainbow') return [hsv((t * 0.18) % 1), hsv((t * 0.18 + 0.28) % 1)];
  if (s.fx === 'lava') return [mixHex(s.a, 0xffffff, 0.15 + 0.15 * Math.sin(t * 5)), s.b];
  return [s.a, s.b];
}

const N = 36;
/** Opacity of the blob that is being drawn; every colour below goes through it. */
let veil = 1;
const rgba = (hex: number, a = 1, additive = false) => ink(hex, a * veil, additive);
export type Mood = 'idle' | 'aim' | 'fly' | 'scared' | 'happy';

export class Blob {
  private r = new Float32Array(N).fill(R);
  private v = new Float32Array(N);
  x = 0; y = 0;
  private lookX = 1; private lookY = 0;
  private blink = 0; private nextBlink = 2;
  private mouth = 0; private smile = 1;
  private up = -Math.PI / 2;
  size = 1;
  private t = 0;

  reset() { this.r.fill(R); this.v.fill(0); this.up = -Math.PI / 2; }

  /** Squashes the jelly along a direction (world space); negative power stretches it. */
  kick(dx: number, dy: number, power: number) {
    const a = Math.atan2(dy, dx);
    for (let i = 0; i < N; i++) {
      const c = Math.cos((i / N) * TAU - a);
      this.v[i] += power * (0.6 * (1 - c * c) - c * c);
    }
  }

  update(dt: number, x: number, y: number, vx: number, vy: number, n: { x: number; y: number } | null, aim: { x: number; y: number; p: number } | null, look: { x: number; y: number }, mood: Mood) {
    this.x = x; this.y = y; this.t += dt;
    const sp = Math.hypot(vx, vy), va = Math.atan2(vy, vx), st = clamp(sp / 1500, 0, 1);
    const na = n ? Math.atan2(n.y, n.x) : 0, breath = n ? Math.sin(this.t * 2.6) * 0.022 : 0;
    // Semi-implicit springs in small sub-steps stay stable at any frame rate.
    const sub = Math.max(1, Math.ceil(dt / 0.006)), h = dt / sub;
    for (let q = 0; q < sub; q++)
      for (let i = 0; i < N; i++) {
        const a = (i / N) * TAU;
        let target = R;
        if (n) {
          const c = Math.cos(a - na), s2 = 1 - c * c;
          target = R * (1 + s2 * (0.16 - breath) - (c > 0 ? c * (0.1 - breath * 2) : 0));
          if (c < -0.05) target = Math.min(target * 1.12, (R * 1.02) / -c);
          if (aim && aim.p > 0) {
            const k = Math.cos(a - Math.atan2(aim.y, aim.x));
            target *= 1 + aim.p * (k > 0 ? k * k * k * 0.42 : 0) - aim.p * (1 - Math.abs(k)) * 0.1;
          }
        } else {
          const c = Math.cos(a - va);
          target = R * (1 + st * (c < 0 ? Math.pow(-c, 5) * 0.95 : c * c * 0.16) - st * (1 - c * c) * 0.17);
        }
        const l = this.r[(i + N - 1) % N], g = this.r[(i + 1) % N];
        this.v[i] += ((target - this.r[i]) * 520 + (l + g - 2 * this.r[i]) * 900 - this.v[i] * 15) * h;
        this.r[i] += this.v[i] * h;
        const lim = n ? -Math.cos(a - na) : 0;
        if (lim > 0.05) { const m = (R * 1.04) / lim; if (this.r[i] > m) { this.r[i] = m; if (this.v[i] > 0) this.v[i] = 0; } }
        this.r[i] = clamp(this.r[i], R * 0.45, R * 2.4);
      }
    const ld = Math.hypot(look.x, look.y) || 1;
    this.lookX = damp(this.lookX, look.x / ld, 14, dt); this.lookY = damp(this.lookY, look.y / ld, 14, dt);
    const upT = n ? na : -Math.PI / 2;
    this.up += angDiff(this.up, upT) * (1 - Math.exp(-10 * dt));
    this.nextBlink -= dt;
    if (this.nextBlink < 0) { this.blink = 1; this.nextBlink = 1.6 + Math.random() * 3.2; }
    this.blink = Math.max(0, this.blink - dt * 7);
    this.mouth = damp(this.mouth, mood === 'fly' ? 0.75 : mood === 'scared' ? 1 : mood === 'happy' ? 0.85 : mood === 'aim' ? 0.22 : 0.12, 12, dt);
    this.smile = damp(this.smile, mood === 'scared' ? -0.4 : mood === 'aim' ? 0.2 : 1, 10, dt);
  }

  /** What lives inside the special skins. */
  private pattern(gl: GL, skin: Skin, s: number, shell: (k: number, ox: number, oy: number, top: number, bot: number, alpha: number) => void) {
    const { x, y, t } = this;
    // A point inside the jelly: angle and share of the radius there, so it follows every squash.
    const at = (a: number, d: number): [number, number] => { const r = this.r[Math.round(((a / TAU) % 1 + 1) * N) % N] * d * s; return [x + Math.cos(a) * r, y + Math.sin(a) * r]; };
    switch (skin.fx) {
      case 'melon':
        shell(0.86, 0, 0, 0xeaffd0, 0xd7f7b0, 1); shell(0.78, 0, 0, 0xff7a86, 0xf0304f, 1);
        for (let i = 0; i < 9; i++) { const [px, py] = at(i * 0.7 + 0.3, i % 2 ? 0.62 : 0.46); gl.sprite('dot', px, py, 3.4 * s, 5.6 * s, i * 0.7, rgba(0x2a1420)); }
        break;
      case 'toxic':
        for (let i = 0; i < 8; i++) { const q = (t * (0.35 + (i % 3) * 0.12) + i * 0.37) % 1, d = (5 + (i % 3) * 3) * Math.sin(q * Math.PI) * s; gl.sprite('dot', x + Math.sin(i * 2.1 + t) * 15 * s, y + (18 - q * 38) * s, d, d, 0, rgba(0xf4ffb0, 0.75)); }
        break;
      case 'frost':
        for (let i = 0; i < 7; i++) { const [px, py] = at(i * 0.9 + t * 0.15, 0.72); gl.sprite('flake', px, py, 13 * s, 13 * s, t * 0.6 + i, rgba(0xffffff, 0.6 + 0.4 * Math.sin(t * 3 + i * 1.7))); }
        break;
      case 'storm': {
        for (let i = 0; i < 3; i++) gl.sprite('dot', x + (i - 1) * 15 * s, y - 13 * s + Math.sin(t * 2 + i) * 1.5, 24 * s, 15 * s, 0, rgba(0xdfe6ff, 0.35));
        const f = (t * 0.9) % 1;
        if (f < 0.22) { const h = Math.floor(t * 0.9) % 3 - 1, a = 1 - f / 0.22, X = x + h * 13 * s; let py = y - 12 * s, px = X; for (let i = 1; i <= 4; i++) { const nx = X + (i % 2 ? 6 : -5) * s, ny = y + (-12 + i * 9) * s; gl.line(px, py, nx, ny, 3.4 * s, rgba(0xfff2a0, a)); px = nx; py = ny; } gl.sprite('glow', X, y, 80 * s, 80 * s, 0, rgba(0xfff2a0, a * 0.7, true)); }
        break;
      }
      case 'void':
        for (let i = 0; i < 12; i++) { const q = 1 - ((t * 0.4 + i / 12) % 1), [px, py] = at(i * 2.4 + t * 1.6 + (1 - q) * 5, q * 0.85); gl.sprite('glow', px, py, 7 * s * q + 2, 7 * s * q + 2, 0, rgba(i % 2 ? 0xd9b3ff : 0x7df0ff, 0.9, true)); }
        break;
      case 'pearl':
        for (let i = 0; i < 5; i++) { const q = Math.max(0, Math.sin(t * 1.7 + i * 1.9)), [px, py] = at(i * 1.3 + 0.4, 0.6); gl.sprite('glow', px, py, 26 * s * q, 26 * s * q, 0, rgba([0xffd0ec, 0xc4fff2, 0xd6d0ff][i % 3], 0.8, true)); }
        break;
      case 'tide':
        for (let k = 0; k < 2; k++) for (let i = 0; i < 9; i++) { const u = i / 8 * 2 - 1, w = Math.sqrt(1 - u * u * 0.9) * 0.5 + 0.5; gl.sprite('dot', x + u * 21 * s, y + (2 + k * 9 + Math.sin(u * 5 + t * (4 - k)) * 3.4) * s, 9 * s * w, 5.5 * s * w, 0, rgba(k ? 0x8ff0ff : 0xffffff, k ? 0.45 : 0.75)); }
        break;
    }
  }

  /** `alpha` below 1 makes the whole blob see-through, face and hat included. */
  draw(gl: GL, skin: Skin, hat: string, charge: boolean, alpha = 1) {
    const s = this.size;
    if (s <= 0.01) return;
    veil = alpha;
    // The shells lie on top of each other: thinner ones add up to the wanted opacity.
    const thin = alpha < 1 ? (1 - Math.pow(1 - alpha, 1 / 2.6)) / alpha : 1;
    const [A, B] = skinColors(skin, this.t), al = skin.fx === 'ghost' ? 0.78 : 1;
    const { x, y } = this, M = N * 2;
    const px: number[] = [], py: number[] = [];
    for (let i = 0; i < M; i++) {
      const k = i >> 1, f = (i & 1) * 0.5, r0 = this.r[(k + N - 1) % N], r1 = this.r[k], r2 = this.r[(k + 1) % N], r3 = this.r[(k + 2) % N];
      const rr = (r1 + 0.5 * f * (r2 - r0 + f * (2 * r0 - 5 * r1 + 4 * r2 - r3 + f * (3 * (r1 - r2) + r3 - r0)))) * s, a = (i / M) * TAU;
      px.push(x + Math.cos(a) * rr); py.push(y + Math.sin(a) * rr);
    }
    if (charge) gl.sprite('glow', x, y, 130 * s, 130 * s, 0, rgba(0x54f0ff, 0.45 + 0.15 * Math.sin(this.t * 12), true));
    if (skin.fx === 'neon' || skin.fx === 'aurora' || skin.fx === 'tide') gl.sprite('glow', x, y, 150 * s, 150 * s, 0, rgba(A, 0.4 + 0.12 * Math.sin(this.t * 3), true));
    if (skin.fx === 'void') { gl.sprite('glow', x, y, 150 * s, 150 * s, 0, rgba(0x9a4bff, 0.5, true)); gl.sprite('swirl', x, y, 104 * s, 104 * s, this.t * 2.4, rgba(0xc79bff, 0.8, true)); }
    if (skin.fx === 'lava' || skin.fx === 'gold') gl.sprite('glow', x, y, 120 * s, 120 * s, 0, rgba(A, 0.35, true));
    // Three nested shells: rim, body gradient, inner light.
    const shell = (k: number, ox: number, oy: number, top: number, bot: number, alpha: number) => {
      const c = (yy: number) => rgba(mixHex(top, bot, clamp((yy - y) / (R * 1.7 * s) + 0.5, 0, 1)), alpha * thin);
      const cx = x + ox, cy = y + oy, cc = c(cy);
      for (let i = 0; i < M; i++) {
        const j = (i + 1) % M, x0 = cx + (px[i] - x) * k, y0 = cy + (py[i] - y) * k, x1 = cx + (px[j] - x) * k, y1 = cy + (py[j] - y) * k;
        gl.tri(cx, cy, x0, y0, x1, y1, cc, c(y0), c(y1));
      }
    };
    shell(1.05, 0, 0.6, shade(B, 0.86), shade(B, 0.7), al);
    shell(0.97, 0, 0, A, B, al);
    shell(0.72, -2.2 * s, -4.4 * s, mixHex(A, 0xffffff, 0.3), mixHex(A, B, 0.55), 0.6 * al);
    if (skin.fx === 'galaxy')
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4 + this.t * 0.4, d = (5 + ((i * 7) % 15)) * s;
        gl.sprite('glow', x + Math.cos(a) * d, y + Math.sin(a) * d * 0.9, 9 * s, 9 * s, 0, rgba(i % 2 ? 0xffd9ff : 0x9fe8ff, 0.55 + 0.45 * Math.sin(this.t * 4 + i), true));
      }
    this.pattern(gl, skin, s, shell);
    // Glossy highlight.
    gl.sprite('dot', x - 9.5 * s, y - 14 * s, 15 * s, 7.5 * s, -0.5, rgba(0xffffff, 0.75 * al));
    gl.sprite('dot', x - 17.5 * s, y - 6.5 * s, 4.5 * s, 5.5 * s, -0.3, rgba(0xffffff, 0.6 * al));

    // Face: two mismatched eyes and a mouth that slide towards the look direction.
    const fx = x + this.lookX * 7.5 * s, fy = y + this.lookY * 6 * s - 1.5 * s, open = this.blink > 0 ? Math.abs(this.blink * 2 - 1) : 1;
    const side = this.lookX >= 0 ? 1 : -1, wide = 1 + (this.mouth - 0.12) * 0.14;
    const eyes: [number, number, number][] = [[-8.2 * side, -4, 10.2], [8.6 * side, -5.4, 8.6]];
    for (const [ex, ey, er] of eyes) {
      const X = fx + ex * s, Y = fy + ey * s, d = er * 2 * s * wide;
      gl.sprite('dot', X, Y + 0.8 * s, d + 2 * s, (d + 2 * s) * lerp(0.12, 1, open), 0, rgba(shade(B, 0.6), 0.35));
      gl.sprite('dot', X, Y, d, d * lerp(0.12, 1, open), 0, rgba(0xffffff));
      if (open > 0.3) {
        const pd = d * 0.56, ox = this.lookX * d * 0.17, oy = this.lookY * d * 0.17;
        gl.sprite('dot', X + ox, Y + oy, pd, pd * open, 0, rgba(0x0b1020));
        gl.sprite('dot', X + ox - pd * 0.16, Y + oy - pd * 0.2, pd * 0.3, pd * 0.3, 0, rgba(0xffffff));
      }
    }
    const mx = fx + 1.5 * side * s, my = fy + 9.5 * s, mw = lerp(6, 8, this.mouth) * s, mo = this.mouth * 10 * s, cur = this.smile * 3.4 * s, K = 8;
    const dark = rgba(0x10142b), tongue = rgba(0xff6b7f);
    for (let i = 0; i < K; i++) {
      const p = (i / K) * 2 - 1, q = ((i + 1) / K) * 2 - 1, top = (u: number) => my - cur * u * u + cur * 0.3, bot = (u: number) => my - cur * u * u + cur * 0.3 + (1 - u * u) * mo + 1.7 * s;
      gl.quad(mx + p * mw, top(p), mx + q * mw, top(q), mx + q * mw, bot(q), mx + p * mw, bot(p), dark);
    }
    if (mo > 3 * s) gl.sprite('dot', mx, my + mo * 0.74, mw * 1.1, mo * 0.46, 0, tongue);

    if (hat) {
      const h = HATS.find((q) => q.id === hat)!;
      if (!gl.atlas.size['hat_' + hat]) return;
      const [w0, h0] = gl.atlas.size['hat_' + hat], w = h.w * s, hh = (w * h0) / w0;
      const k = Math.round((this.up / TAU) * N + N * 2) % N, d = (this.r[k] + h.dy - 4) * s;
      gl.sprite('hat_' + hat, x + Math.cos(this.up) * d, y + Math.sin(this.up) * d + (hat === 'halo' ? Math.sin(this.t * 3) * 2 : 0), w, hh, this.up + Math.PI / 2 + this.lookX * 0.12, rgba(0xffffff));
    }
  }
}
