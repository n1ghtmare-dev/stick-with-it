/** Level opening: the hero bursts out of the finish and flies the whole route back to the start. */
import { clamp, lerp } from '../core/math.ts';
import type { Sim } from './sim.ts';

/** Seconds: popping out of the portal, and settling at the start. */
export const POP = 0.8, LAND = 0.4;

export class Intro {
  t = 0;
  /** The player is in a hurry. */
  fast = false;
  readonly flight: number;
  /** Position along the route, updated by `at`. */
  x = 0; y = 0; vx = 0; vy = 0;
  private pts: Float64Array;
  private len: Float64Array;
  private n: number;

  constructor(s: Sim, startX: number, startY: number) {
    // Gems are laid along the intended way, so visiting them backwards shows the route.
    const g = s.goal!, stops = [[g.x, g.y], ...s.picks.filter((p) => p.kind === 'gem').map((p) => [p.x, p.y]).reverse(), [startX, startY]], out: number[] = [];
    const p = (i: number) => stops[clamp(i, 0, stops.length - 1)];
    for (let i = 0; i < stops.length - 1; i++)
      for (let k = 0; k < 24; k++) {
        const u = k / 24, a = p(i - 1), b = p(i), c = p(i + 1), d = p(i + 2);
        for (const q of [0, 1]) out.push(b[q] + 0.5 * u * (c[q] - a[q] + u * (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q] + u * (3 * (b[q] - c[q]) + d[q] - a[q]))));
      }
    out.push(startX, startY);
    this.pts = Float64Array.from(out); this.n = out.length / 2; this.len = new Float64Array(this.n);
    for (let i = 1; i < this.n; i++) this.len[i] = this.len[i - 1] + Math.hypot(out[i * 2] - out[i * 2 - 2], out[i * 2 + 1] - out[i * 2 - 1]);
    this.flight = clamp(this.len[this.n - 1] / 820, 2.4, 4.8);
    this.at(0);
  }
  get total() { return POP + this.flight + LAND; }
  /** Flight progress 0..1, eased at both ends. */
  get u() { const k = clamp((this.t - POP) / this.flight, 0, 1); return k * k * k * (k * (k * 6 - 15) + 10); }

  at(u: number) {
    const d = u * this.len[this.n - 1], { pts, len } = this;
    let i = 1;
    while (i < this.n - 1 && len[i] < d) i++;
    const k = clamp((d - len[i - 1]) / (len[i] - len[i - 1] || 1), 0, 1);
    this.x = lerp(pts[i * 2 - 2], pts[i * 2], k); this.y = lerp(pts[i * 2 - 1], pts[i * 2 + 1], k);
  }
}
