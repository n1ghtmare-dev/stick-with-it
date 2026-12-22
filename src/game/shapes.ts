import { dcos, dsin, hyp } from '../core/dmath.ts';
import { TAU, clamp, noise2 } from '../core/math.ts';

/** Per-edge surface material. */
export const ROCK = 0, ICE = 1, BOUNCE = 2, SPIKE = 3;
export type Mat = 0 | 1 | 2 | 3;

/** Rounds the corners of a clockwise control polygon, resamples it evenly and makes it slightly organic. */
export function outline(ctrl: number[], round = 34, jitter = 5, step = 26, seed = 1): Float32Array {
  const n = ctrl.length / 2;
  const raw: number[] = [];
  for (let i = 0; i < n; i++) {
    const p = (i + n - 1) % n, q = (i + 1) % n;
    const x = ctrl[i * 2], y = ctrl[i * 2 + 1];
    const ax = ctrl[p * 2] - x, ay = ctrl[p * 2 + 1] - y, bx = ctrl[q * 2] - x, by = ctrl[q * 2 + 1] - y;
    const la = hyp(ax, ay), lb = hyp(bx, by);
    const r = Math.min(round, la * 0.46, lb * 0.46);
    const x0 = x + (ax / la) * r, y0 = y + (ay / la) * r, x1 = x + (bx / lb) * r, y1 = y + (by / lb) * r;
    for (let k = 0; k <= 5; k++) {
      const t = k / 5, u = 1 - t;
      raw.push(u * u * x0 + 2 * u * t * x + t * t * x1, u * u * y0 + 2 * u * t * y + t * t * y1);
    }
  }
  const m = raw.length / 2;
  let per = 0;
  const len: number[] = [];
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m;
    const l = hyp(raw[j * 2] - raw[i * 2], raw[j * 2 + 1] - raw[i * 2 + 1]);
    len.push(l);
    per += l;
  }
  const count = Math.max(8, Math.round(per / step));
  const out = new Float32Array(count * 2);
  let seg = 0, acc = 0;
  for (let k = 0; k < count; k++) {
    const d = (k / count) * per;
    while (acc + len[seg] < d && seg < m - 1) acc += len[seg++];
    const t = len[seg] > 0 ? (d - acc) / len[seg] : 0;
    const j = (seg + 1) % m;
    out[k * 2] = raw[seg * 2] + (raw[j * 2] - raw[seg * 2]) * t;
    out[k * 2 + 1] = raw[seg * 2 + 1] + (raw[j * 2 + 1] - raw[seg * 2 + 1]) * t;
  }
  if (jitter > 0) {
    const src = out.slice();
    for (let k = 0; k < count; k++) {
      const a = (k + count - 1) % count, b = (k + 1) % count;
      const tx = src[b * 2] - src[a * 2], ty = src[b * 2 + 1] - src[a * 2 + 1], l = hyp(tx, ty) || 1;
      const o = (noise2(src[k * 2] / 70, src[k * 2 + 1] / 70, seed) - 0.5) * 2 * jitter;
      out[k * 2] += (ty / l) * o;
      out[k * 2 + 1] -= (tx / l) * o;
    }
  }
  return out;
}

export const box = (w: number, h: number) => [-w / 2, -h / 2, w / 2, -h / 2, w / 2, h / 2, -w / 2, h / 2];

/** Slab whose sides slant inwards towards the bottom, like the floating islands on the poster. */
export function slab(w: number, h: number, seed: number): number[] {
  const a = noise2(seed * 1.37, 3.1) - 0.5, b = noise2(seed * 2.11, 9.7) - 0.5;
  const c = clamp(h * 0.35, 6, 70), t = Math.min(14, h * 0.12);
  return [-w / 2, -h / 2 + a * t, w / 2, -h / 2 + b * t, w / 2 - c * (0.35 + b * 0.6), h / 2 - b * t, -w / 2 + c * (0.35 + a * 0.6), h / 2 + a * t];
}

export function ngon(r: number, n = 24, sq = 1): number[] {
  const p: number[] = [];
  for (let i = 0; i < n; i++) p.push(dcos((i / n) * TAU) * r, dsin((i / n) * TAU) * r * sq);
  return p;
}
