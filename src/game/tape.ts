/**
 * A recorded run. The world is exact arithmetic, so the launches alone bring the whole run back, on any phone and
 * on the server: a couple of kilobytes instead of a video.
 */
import { dcos, dsin } from '../core/dmath.ts';
import { TAU, clamp } from '../core/math.ts';
import { Climb } from './climb.ts';
import { LEVELS, buildLevel } from './levels.ts';
import { STEP } from './sim.ts';
import type { Sim } from './sim.ts';

/** Raise it whenever levels, the tower or the physics change: older tapes would show nonsense. A test watches over it. */
export const TAPE = 1;

/** One launch: the step it happens at, the angle in 1/65536 of a turn, the power in 1/255. */
export interface Shot { t: number; a: number; p: number }
export interface Tape { kind: 'c' | 'l'; /** Day of the daily route (0 for a free climb), or the number of the level. */ n: number; seed: number; /** Steps from start to end. */ end: number; shots: Shot[]; /** Rules of the tower of a climb, 0 if left out, see RULES. Written as the kind, `c`, `f` or `g`, so older tapes stay good. */ rules?: number }

/** What the finger says, on the grid of the tape. The player flies exactly what is recorded. */
export const toShot = (x: number, y: number, p: number, t: number): Shot => ({ t, a: Math.round((Math.atan2(y, x) / TAU) * 65536) & 65535, p: Math.round(clamp(p, 0, 1) * 255) });
export const aimOf = (q: Shot) => { const a = (q.a / 65536) * TAU; return { x: dcos(a), y: dsin(a), p: q.p / 255 }; };
export const shoot = (s: Sim, q: Shot) => { const v = aimOf(q); return s.launch(v.x, v.y, v.p); };

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** Letter of a climb under each of the rules. */
const KINDS = 'cfg';
export const MAX_TAPE = 20_000;
/** Longest run worth keeping: 40 minutes. */
const MAX_END = 40 * 60 / STEP;

export function pack(q: Tape): string {
  const b: number[] = [];
  let was = 0;
  for (const s of q.shots) {
    let d = s.t - was; was = s.t;
    while (d > 127) { b.push((d & 127) | 128); d >>>= 7; }
    b.push(d, s.a >> 8, s.a & 255, s.p);
  }
  let out = '';
  for (let i = 0; i < b.length; i += 3) {
    const v = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0), n = Math.min(3, b.length - i);
    for (let k = 0; k <= n; k++) out += ABC[(v >> (18 - k * 6)) & 63];
  }
  return [TAPE, q.kind === 'c' ? KINDS[q.rules ?? 0] : 'l', q.n.toString(36), q.seed.toString(36), q.end.toString(36), out].join('.');
}

/** Returns null for anything that is not a tape of this version. `own`: a run kept on this phone may be of any length. */
export function unpack(s: unknown, own = false): Tape | null {
  if (typeof s !== 'string' || (!own && s.length > MAX_TAPE)) return null;
  const m = /^(\d+)\.([clfg])\.([0-9a-z]{1,6})\.([0-9a-z]{1,7})\.([0-9a-z]{1,5})\.([\w-]*)$/.exec(s);
  if (!m || +m[1] !== TAPE) return null;
  const q: Tape = { ...(m[2] === 'l' ? { kind: 'l' } : { kind: 'c', rules: KINDS.indexOf(m[2]) }), n: parseInt(m[3], 36), seed: parseInt(m[4], 36), end: parseInt(m[5], 36), shots: [] }, b: number[] = [];
  if ((!own && q.end > MAX_END) || (q.kind === 'l' && q.n >= LEVELS.length)) return null;
  for (let i = 0; i < m[6].length; i += 4) {
    let v = 0; const n = Math.min(4, m[6].length - i);
    for (let k = 0; k < 4; k++) v = (v << 6) | (k < n ? ABC.indexOf(m[6][i + k]) : 0);
    for (let k = 0; k < n - 1; k++) b.push((v >> (16 - k * 8)) & 255);
  }
  let t = 0;
  for (let i = 0; i < b.length;) {
    let d = 0, k = 0;
    for (; b[i] & 128 && k < 21; k += 7) d |= (b[i++] & 127) << k;
    d |= b[i++] << k; t += d;
    if (i + 3 > b.length || t > q.end) return null;
    q.shots.push({ t, a: (b[i] << 8) | b[i + 1], p: b[i + 2] }); i += 3;
  }
  return q;
}

/** The tower of a tape under the rules it was climbed by. */
export const climbOf = (q: Tape) => new Climb(q.n, q.seed, undefined, undefined, q.rules ?? 0);

/** A level at the moment the player takes over. */
export function openLevel(i: number) {
  const b = buildLevel(i), s = b.sim;
  for (let t = 0; t < 1.5 && !s.at; t += STEP) s.step();
  s.events.length = 0; s.launches = 0;
  return b;
}

/** Brings an interrupted climb back to the very step it was left at. The caller has built the same tower. */
export function rewind(q: Tape, c: Climb) {
  const s = c.sim;
  for (let t = 0, i = 0; ; t++) {
    // A launch of the last step has been made already, though the world has not moved since.
    while (q.shots[i]?.t === t) shoot(s, q.shots[i++]);
    if (t < q.end && !s.dead) c.step();
    s.events.length = 0;
    if (t >= q.end || s.dead) return;
  }
}

export interface Outcome { won: boolean; metres: number; launches: number; gems: number; ticks: number }
/** Plays a tape without a screen. `breathe` lets the caller do other work during a long one. */
export async function judge(q: Tape, breathe: () => Promise<void> = async () => {}): Promise<Outcome> {
  const c = q.kind === 'c' ? climbOf(q) : null, s = c?.sim ?? openLevel(q.n).sim;
  let t = 0, i = 0;
  for (; t <= q.end + 2 && !s.dead && !s.won; t++) {
    while (q.shots[i]?.t === t) shoot(s, q.shots[i++]);
    if (c) c.step(); else s.step();
    s.events.length = 0;
    if (t % 1200 === 1199) await breathe();
  }
  return { won: s.won, metres: c?.metres ?? 0, launches: s.launches, gems: s.gems, ticks: t };
}
