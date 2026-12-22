/** The hero: a ring of springs wrapped around the physics point, with a very expressive face. */
import { TAU, angDiff, clamp, damp, lerp } from '../core/math.ts';
import { R } from '../game/sim.ts';
import { mixHex, rgba, shade } from './gl.ts';
import type { GL } from './gl.ts';

export type Fx = 'none' | 'rainbow' | 'lava' | 'galaxy' | 'gold' | 'ghost';
export interface Skin { id: string; ru: string; en: string; price: number; a: number; b: number; fx: Fx }
export const SKINS: Skin[] = [
  { id: 'drop', ru: 'Капля', en: 'Droplet', price: 0, a: 0x35dcff, b: 0x1178ff, fx: 'none' },
  { id: 'lime', ru: 'Лайм', en: 'Lime', price: 60, a: 0xc6f24e, b: 0x3fae3a, fx: 'none' },
  { id: 'peach', ru: 'Персик', en: 'Peach', price: 60, a: 0xffc38a, b: 0xff6a6a, fx: 'none' },
  { id: 'grape', ru: 'Виноград', en: 'Grape', price: 120, a: 0xc79bff, b: 0x6a3be0, fx: 'none' },
  { id: 'bubble', ru: 'Жвачка', en: 'Bubblegum', price: 120, a: 0xffa6d8, b: 0xff4a9d, fx: 'none' },
  { id: 'milk', ru: 'Молоко', en: 'Milk', price: 200, a: 0xffffff, b: 0xb9cbe6, fx: 'none' },
  { id: 'ink', ru: 'Клякса', en: 'Ink', price: 200, a: 0x5a5f8a, b: 0x191a33, fx: 'none' },
  { id: 'lava', ru: 'Лава', en: 'Lava', price: 400, a: 0xffd23c, b: 0xf0331a, fx: 'lava' },
  { id: 'ghost', ru: 'Призрак', en: 'Ghost', price: 500, a: 0xd8fff6, b: 0x5fd6c0, fx: 'ghost' },
  { id: 'galaxy', ru: 'Галактика', en: 'Galaxy', price: 800, a: 0xa06bff, b: 0x1a1450, fx: 'galaxy' },
  { id: 'rainbow', ru: 'Радуга', en: 'Rainbow', price: 1200, a: 0xff5d7a, b: 0x5d7aff, fx: 'rainbow' },
  { id: 'gold', ru: 'Золото', en: 'Pure Gold', price: 2000, a: 0xffec8a, b: 0xe09a12, fx: 'gold' },
];
export interface Hat { id: string; ru: string; en: string; price: number; w: number; dy: number }
export const HATS: Hat[] = [
  { id: '', ru: 'Без шапки', en: 'No hat', price: 0, w: 0, dy: 0 },
  { id: 'sprout', ru: 'Росток', en: 'Sprout', price: 80, w: 34, dy: 9 },
  { id: 'party', ru: 'Колпак', en: 'Party hat', price: 150, w: 30, dy: 13 },
  { id: 'horns', ru: 'Рожки', en: 'Horns', price: 250, w: 50, dy: 0 },
  { id: 'top', ru: 'Цилиндр', en: 'Top hat', price: 400, w: 44, dy: 13 },
  { id: 'halo', ru: 'Нимб', en: 'Halo', price: 700, w: 44, dy: 16 },
  { id: 'crown', ru: 'Корона', en: 'Crown', price: 1500, w: 42, dy: 9 },
];

const hsv = (h: number) => {
  const f = (n: number) => { const k = (n + h * 6) % 6; return Math.round(255 * (1 - 0.72 * Math.max(0, Math.min(k, 4 - k, 1)))); };
  return (f(5) << 16) | (f(3) << 8) | f(1);
};
export function skinColors(s: Skin, t: number): [number, number] {
  if (s.fx === 'rainbow') return [hsv((t * 0.18) % 1), hsv((t * 0.18 + 0.28) % 1)];
  if (s.fx === 'lava') return [mixHex(s.a, 0xffffff, 0.15 + 0.15 * Math.sin(t * 5)), s.b];
  return [s.a, s.b];
}

const N = 36;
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

  draw(gl: GL, skin: Skin, hat: string, charge: boolean) {
    const s = this.size;
    if (s <= 0.01) return;
    const [A, B] = skinColors(skin, this.t), al = skin.fx === 'ghost' ? 0.78 : 1;
    const { x, y } = this, M = N * 2;
    const px: number[] = [], py: number[] = [];
    for (let i = 0; i < M; i++) {
      const k = i >> 1, f = (i & 1) * 0.5, r0 = this.r[(k + N - 1) % N], r1 = this.r[k], r2 = this.r[(k + 1) % N], r3 = this.r[(k + 2) % N];
      const rr = (r1 + 0.5 * f * (r2 - r0 + f * (2 * r0 - 5 * r1 + 4 * r2 - r3 + f * (3 * (r1 - r2) + r3 - r0)))) * s, a = (i / M) * TAU;
      px.push(x + Math.cos(a) * rr); py.push(y + Math.sin(a) * rr);
    }
    if (charge) gl.sprite('glow', x, y, 130 * s, 130 * s, 0, rgba(0x54f0ff, 0.45 + 0.15 * Math.sin(this.t * 12), true));
    if (skin.fx === 'lava' || skin.fx === 'gold') gl.sprite('glow', x, y, 120 * s, 120 * s, 0, rgba(A, 0.35, true));
    // Three nested shells: rim, body gradient, inner light.
    const shell = (k: number, ox: number, oy: number, top: number, bot: number, alpha: number) => {
      const c = (yy: number) => rgba(mixHex(top, bot, clamp((yy - y) / (R * 1.7 * s) + 0.5, 0, 1)), alpha);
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
      const h = HATS.find((q) => q.id === hat)!, [w0, h0] = gl.atlas.size['hat_' + hat], w = h.w * s, hh = (w * h0) / w0;
      const k = Math.round((this.up / TAU) * N + N * 2) % N, d = (this.r[k] + h.dy - 4) * s;
      gl.sprite('hat_' + hat, x + Math.cos(this.up) * d, y + Math.sin(this.up) * d + (hat === 'halo' ? Math.sin(this.t * 3) * 2 : 0), w, hh, this.up + Math.PI / 2 + this.lookX * 0.12);
    }
  }
}
