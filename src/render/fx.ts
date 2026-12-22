/** Particles, splat decals, speed trail and expanding rings. Fixed-size pools, no per-frame allocation. */
import { TAU, clamp } from '../core/math.ts';
import type { Body } from '../game/sim.ts';
import { rgba } from './gl.ts';
import type { GL } from './gl.ts';

const MAXP = 700, F = 11;
const DROP = 0, DOT = 1, GLOW = 2, SMOKE = 3;
interface Decal { b: Body; x: number; y: number; s: number; rot: number; k: number; hex: number; t: number }
interface Ring { x: number; y: number; r: number; t: number; T: number; hex: number }
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export class Effects {
  /** x y vx vy life maxLife size gravity drag colour type */
  private p = new Float64Array(MAXP * F);
  private at = 0;
  private decals: Decal[] = [];
  private rings: Ring[] = [];
  private trail: { x: number; y: number; t: number }[] = [];
  /** Seconds a trail stays visible; the level opening paints a longer one. */
  trailLife = 0.3;

  clear() { this.p.fill(0); this.decals.length = this.rings.length = this.trail.length = 0; }

  add(type: number, x: number, y: number, vx: number, vy: number, life: number, size: number, hex: number, g = 1500, drag = 0.6) {
    const o = this.at * F;
    this.at = (this.at + 1) % MAXP;
    this.p.set([x, y, vx, vy, life, life, size, g, drag, hex, type], o);
  }

  /** Elongated paint drops, the signature look of the game. */
  splash(x: number, y: number, dx: number, dy: number, power: number, n: number, hex: number, spread = 1.1) {
    const a = Math.atan2(dy, dx);
    for (let i = 0; i < n; i++) {
      const q = a + rnd(-spread, spread) * (0.4 + Math.random()), s = power * rnd(0.25, 1.05);
      this.add(DROP, x, y, Math.cos(q) * s, Math.sin(q) * s, rnd(0.35, 0.85), rnd(5, 12), hex);
    }
  }
  burst(x: number, y: number, n: number, hex: number, power = 420, type = GLOW, g = 200) {
    for (let i = 0; i < n; i++) { const a = Math.random() * TAU, s = power * rnd(0.2, 1); this.add(type, x, y, Math.cos(a) * s, Math.sin(a) * s, rnd(0.35, 0.9), rnd(10, 26), hex, g, 2.4); }
  }
  smoke(x: number, y: number, vx: number, vy: number, hex = 0xffffff, size = 22) { this.add(SMOKE, x, y, vx + rnd(-40, 40), vy + rnd(-40, 40), rnd(0.35, 0.8), size, hex, -90, 2); }
  spark(x: number, y: number, vx: number, vy: number, hex: number, size = 14) { this.add(GLOW, x, y, vx, vy, rnd(0.25, 0.6), size, hex, 0, 2); }
  debris(x: number, y: number, n: number, hex: number) { for (let i = 0; i < n; i++) this.add(DOT, x + rnd(-80, 80), y + rnd(-20, 20), rnd(-160, 160), rnd(-240, 60), rnd(0.5, 1), rnd(8, 20), hex); }
  ring(x: number, y: number, r: number, hex: number, T = 0.45) { this.rings.push({ x, y, r, t: 0, T, hex }); }

  /** Paint stains clipped to the terrain by the stencil buffer. */
  stain(b: Body, x: number, y: number, nx: number, ny: number, power: number, hex: number) {
    const n = 2 + Math.round(clamp(power / 420, 0, 3));
    for (let i = 0; i < n; i++) {
      const o = (Math.random() - 0.5) * (30 + power * 0.07) * (i ? 1.6 : 0.2), wx = x - ny * o - nx * rnd(0, 14) - b.x, wy = y + nx * o - ny * rnd(0, 14) - b.y;
      this.decals.push({ b, x: wx * b.ca + wy * b.sa, y: -wx * b.sa + wy * b.ca, s: i ? rnd(22, 48) : 58 + power * 0.03, rot: Math.random() * TAU, k: Math.floor(Math.random() * 4), hex, t: 0 });
    }
    if (this.decals.length > 160) this.decals.splice(0, this.decals.length - 160);
  }
  forget(b: Body) { this.decals = this.decals.filter((d) => d.b !== b); }

  trailAt(x: number, y: number, on: boolean) {
    if (on) this.trail.push({ x, y, t: 0 });
  }

  update(dt: number) {
    const p = this.p;
    for (let o = 0; o < p.length; o += F) {
      if (p[o + 4] <= 0) continue;
      p[o + 4] -= dt;
      const k = Math.exp(-p[o + 8] * dt);
      p[o + 2] *= k; p[o + 3] = p[o + 3] * k + p[o + 7] * dt;
      p[o] += p[o + 2] * dt; p[o + 1] += p[o + 3] * dt;
    }
    for (const r of this.rings) r.t += dt / r.T;
    this.rings = this.rings.filter((r) => r.t < 1);
    for (const d of this.decals) d.t += dt;
    for (const q of this.trail) q.t += dt / this.trailLife;
    while (this.trail.length && this.trail[0].t >= 1) this.trail.shift();
  }

  drawDecals(gl: GL) {
    for (const d of this.decals) {
      if (d.b.off) continue;
      const b = d.b, pop = d.t < 0.12 ? 0.5 + (d.t / 0.12) * 0.62 : 1.12 - Math.min(0.12, (d.t - 0.12) * 1.2), a = clamp(1 - (d.t - 14) / 8, 0, 1);
      if (a > 0) gl.sprite('splat' + d.k, b.x + d.x * b.ca - d.y * b.sa, b.y + d.x * b.sa + d.y * b.ca, d.s * 1.5 * pop, d.s * 1.5 * pop, d.rot + b.a, rgba(d.hex, 0.82 * a));
    }
  }

  drawTrail(gl: GL, hex: number, width: number) {
    const t = this.trail;
    for (let i = 1; i < t.length; i++) {
      const a = t[i - 1], b = t[i], dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy);
      if (l < 0.5 || l > 420) continue;
      const nx = -dy / l, ny = dx / l, wa = width * (1 - a.t), wb = width * (1 - b.t), ca = rgba(hex, 0.5 * (1 - a.t)), cb = rgba(hex, 0.5 * (1 - b.t));
      gl.quad(a.x + nx * wa, a.y + ny * wa, b.x + nx * wb, b.y + ny * wb, b.x - nx * wb, b.y - ny * wb, a.x - nx * wa, a.y - ny * wa, ca, cb, cb, ca);
    }
  }

  draw(gl: GL) {
    const p = this.p;
    for (let o = 0; o < p.length; o += F) {
      if (p[o + 4] <= 0) continue;
      const k = p[o + 4] / p[o + 5], s = p[o + 6], hex = p[o + 9], x = p[o], y = p[o + 1];
      switch (p[o + 10]) {
        case DROP: { const v = Math.hypot(p[o + 2], p[o + 3]), w = s * Math.min(1, k * 1.8); gl.sprite('drop', x, y, w * (1.1 + v * 0.0052), w, Math.atan2(p[o + 3], p[o + 2]), rgba(hex)); break; }
        case DOT: gl.sprite('dot', x, y, s * k, s * k, 0, rgba(hex)); break;
        case GLOW: gl.sprite('glow', x, y, s * (0.5 + k), s * (0.5 + k), 0, rgba(hex, k, true)); break;
        default: gl.sprite('dot', x, y, s * (1.9 - k), s * (1.9 - k), 0, rgba(hex, k * 0.4));
      }
    }
    for (const r of this.rings) { const e = 1 - Math.pow(1 - r.t, 3), d = r.r * 2 * e; gl.sprite('ring', r.x, r.y, d, d, 0, rgba(r.hex, (1 - r.t) * 0.8)); }
  }
}
