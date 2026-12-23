/** Where the blob comes back to life in the open world: always holding on to something, never above a trap with no jump left. */
import { SPIKE } from './shapes.ts';
import { R, Sim, closest, near } from './sim.ts';
import type { Body } from './sim.ts';

export interface Spot { x: number; y: number }

/** Blocks that will be the same when the blob returns. */
export const steady = (b: Body) => b.kind === 'solid' && !b.crumble && !b.move && !b.spin && !b.swing && !b.off;

/** Untouchable after coming back, seconds: enough for a crawler to walk past. */
const GRACE = 1.6;

/** Surface point `d` away from edge `i` of a block, in world coordinates, with the normal. */
function over(b: Body, i: number, d: number) {
  const j = (i + 1) % b.n, p = b.pts, ex = p[j * 2] - p[i * 2], ey = p[j * 2 + 1] - p[i * 2 + 1], l = Math.hypot(ex, ey) || 1;
  const nx = ey / l, ny = -ex / l, x = (p[i * 2] + p[j * 2]) / 2 + nx * d, y = (p[i * 2 + 1] + p[j * 2 + 1]) / 2 + ny * d;
  return { x: b.x + x * b.ca - y * b.sa, y: b.y + x * b.sa + y * b.ca, nx: nx * b.ca - ny * b.sa, ny: nx * b.sa + ny * b.ca };
}

/** Closest free piece of a surface that holds: no spikes within reach, no other block in the way. */
function surface(s: Sim, x: number, y: number, reach: number, calm: boolean) {
  let best: { b: Body; x: number; y: number; nx: number; ny: number } | null = null, bd = reach * reach;
  for (const b of s.bodies) {
    if (!steady(b) || !near(b, x, y, reach + R)) continue;
    if (calm && s.hazards.some((h) => h.body === b)) continue;
    for (let i = 0; i < b.n; i++) {
      if (b.mats[i] === SPIKE) continue;
      const q = over(b, i, R), d = (q.x - x) ** 2 + (q.y - y) ** 2;
      if (d >= bd || (calm && q.ny > -0.9)) continue;
      if (!clear(s, b, q.x, q.y, calm)) continue;
      bd = d; best = { b, ...q };
    }
  }
  return best;
}

function clear(s: Sim, own: Body, x: number, y: number, calm: boolean) {
  const gap = calm ? 70 : 14;
  for (const o of s.bodies) {
    if (o.off || !near(o, x, y, R + gap)) continue;
    if (o !== own && closest(o, x, y) < R + gap) return false;
    for (let i = 0; i < o.n; i++) if (o.mats[i] === SPIKE) { const q = over(o, i, 0); if (Math.hypot(q.x - x, q.y - y) < R + gap + 13) return false; }
  }
  return !s.hazards.some((h) => !h.body && Math.hypot(h.x + (h.move?.dx ?? 0) / 2 - x, h.y + (h.move?.dy ?? 0) / 2 - y) < h.r + R + gap + Math.hypot(h.move?.dx ?? 0, h.move?.dy ?? 0) / 2);
}

/** Is the blob holding on to a place worth remembering? */
export function worth(s: Sim): boolean {
  const b = s.at;
  return !!b && steady(b) && clear(s, b, s.x, s.y, false);
}

/**
 * Brings the blob back at `p`, holding on to the surface there. When the place is no good, or `calm` asks for
 * an easy one, the closest quiet top of a block is taken. Returns the place, or null when nothing is around.
 */
export function revive(s: Sim, p: Spot, calm = false): Spot | null {
  const q = (calm ? null : surface(s, p.x, p.y, 60, false)) ?? surface(s, p.x, p.y, 2400, true) ?? surface(s, p.x, p.y, 2400, false);
  s.spawn(q?.x ?? p.x, q?.y ?? p.y);
  s.guard = GRACE;
  if (!q) { s.charge = s.air + 1; return null; }
  s.hold(q.b, q.nx, q.ny);
  return { x: q.x, y: q.y };
}
