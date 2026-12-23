/** Lays out a stretch of a tower so that nothing ever runs into anything: every thing claims the whole area it can reach while moving. */
import { TAU, rng } from '../core/math.ts';
import type { Rng } from '../core/math.ts';
import { dcos } from '../core/dmath.ts';
import { Builder } from './builder.ts';
import { R } from './sim.ts';
import type { Body, Move } from './sim.ts';

export const CLIMB_CHUNK = 1500;
/** Room for the blob to pass between any two things. */
const GAP = R * 2 + 12;
type Box = [x0: number, y0: number, x1: number, y1: number];
const hits = (a: Box, b: Box, m: number) => a[0] < b[2] + m && a[2] > b[0] - m && a[1] < b[3] + m && a[3] > b[1] - m;
const swept = (q: Box, m?: Partial<Move>): Box => {
  const dx = m?.dx ?? 0, dy = m?.dy ?? 0;
  return [q[0] + Math.min(0, dx), q[1] + Math.min(0, dy), q[2] + Math.max(0, dx), q[3] + Math.max(0, dy)];
};
function reach(b: Body): Box {
  // Barrels drift when somebody lands on them.
  const loose = b.kind === 'barrel' ? 30 : 0;
  if (b.spin || b.swing || loose) { const r = b.br + loose; return swept([b.x - r, b.y - r, b.x + r, b.y + r], b.move); }
  const q: Box = [1e9, 1e9, -1e9, -1e9];
  for (let i = 0; i < b.n; i++) {
    const x = b.x + b.pts[i * 2] * b.ca - b.pts[i * 2 + 1] * b.sa, y = b.y + b.pts[i * 2] * b.sa + b.pts[i * 2 + 1] * b.ca;
    q[0] = Math.min(q[0], x); q[1] = Math.min(q[1], y); q[2] = Math.max(q[2], x); q[3] = Math.max(q[3], y);
  }
  return swept(q, b.move);
}

export class Plot {
  readonly b: Builder;
  readonly r: Rng;
  /** Upper and lower edge of this stretch; y grows downwards. */
  readonly top: number; readonly low: number;
  /** Where the next step goes. */
  y: number;
  side: number;
  private taken: Box[] = [];
  private blades: Box[] = [];
  /** Hazards and drops are placed last, when all the blocks are known. */
  private later: (() => void)[] = [];

  constructor(i: number, biome: number, seed: number) {
    this.r = rng(seed); this.b = new Builder(biome, seed & 0xffffff);
    this.low = -i * CLIMB_CHUNK; this.top = this.low - CLIMB_CHUNK;
    this.y = this.low - 130; this.side = this.r() < 0.5 ? -1 : 1;
  }

  /** Number between a and b. */
  n(a: number, b: number) { return a + (b - a) * this.r(); }
  flip() { this.side = -this.side; return this.side; }
  /** Keeps an area free of blocks. */
  claim(x0: number, y0: number, x1: number, y1: number) { this.taken.push([x0, y0, x1, y1]); }

  /** Puts a block at the height or a little above it; null when there is no room. */
  fit(y: number, make: (y: number) => Body, tries = 9): Body | null {
    for (let k = 0; k < tries; k++) {
      const o = make(y - k * 34), q = reach(o);
      if (q[1] >= this.top + GAP / 2 && q[3] <= this.low - GAP / 2 && !this.taken.some((t) => hits(q, t, GAP))) { this.taken.push(q); return o; }
      this.b.sim.bodies.pop();
    }
    return null;
  }
  /** Something that grows on a block that is already there. */
  grow(o: Body) { const q = reach(o); q[1] -= 90; this.taken.push(q); return o; }

  saw(x: number, y: number, r = 42, move?: Partial<Move> & { T: number }) {
    this.later.push(() => {
      for (const m of move ? [move, { ...move, dx: (move.dx ?? 0) / 2, dy: (move.dy ?? 0) / 2 }] : [undefined])
        for (const dy of [0, -50, 50, -110, 110])
          for (const dx of [0, 60, -60, 130, -130]) {
            const q = swept([x + dx - r, y + dy - r, x + dx + r, y + dy + r], m);
            if (q[0] < -400 || q[2] > 400 || q[1] < this.top + GAP || q[3] > this.low - GAP || this.taken.some((t) => hits(q, t, GAP)) || this.blades.some((t) => hits(q, t, GAP * 1.4))) continue;
            this.blades.push(q); this.b.saw(x + dx, y + dy, r, m);
            return;
          }
    });
  }
  laser(y: number, T: number, on: number, half = 320) {
    const ph = this.r();
    this.later.push(() => {
      for (const dy of [0, -30, 30, -60, 60, -100, 100, -140, 140]) {
        const q: Box = [-half, y + dy - 18, half, y + dy + 18];
        if (q[1] < this.top + 60 || q[3] > this.low - 60 || [...this.taken, ...this.blades].some((t) => hits(q, t, 26))) continue;
        this.blades.push(q); this.b.laser(-half, y + dy, half, y + dy, T, on, ph);
        return;
      }
    });
  }
  private item(kind: 'gem' | 'orb', r: number, xy: number[]) {
    this.later.push(() => {
      for (let i = 0; i < xy.length; i += 2) {
        const x = xy[i], y = xy[i + 1], q: Box = [x - r, y - r, x + r, y + r];
        if (Math.abs(x) < 420 && y - r > this.top && y + r < this.low && !this.b.sim.bodies.some((o) => hits(q, reach(o), 4))) this.b[kind](x, y);
      }
    });
  }
  gem(...xy: number[]) { this.item('gem', 24, xy); }
  orb(...xy: number[]) { this.item('orb', 34, xy); }
  /** A vertical row of drops. */
  row(x: number, y0: number, y1: number, n: number, wave = 0) {
    for (let i = 0; i < n; i++) { const f = n > 1 ? i / (n - 1) : 0; this.gem(x + wave * dcos(f * TAU), y0 + (y1 - y0) * f); }
  }
  done() { for (const f of this.later) f(); return this.b; }
}
