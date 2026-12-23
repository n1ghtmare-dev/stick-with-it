/**
 * Two blobs in one deterministic world with rollback.
 *
 * Both phones run this very simulation and exchange only inputs (launches and ink), which are rare.
 * Until a rival input arrives we assume there was none. When it turns out to be in the past, the world
 * is rewound to that tick and replayed, so both phones always agree on who hit whom.
 */
import { clamp } from '../core/math.ts';
import { hyp } from '../core/dmath.ts';
import { duelGoo } from '../net/protocol.ts';
import type { DuelPacket, PackedInput } from '../net/protocol.ts';
import type { Builder } from './builder.ts';
import { R, STEP, Sim, closest, near } from './sim.ts';
import type { Body, Cannon, Pick, SimEvent } from './sim.ts';
import { CLIMB_CHUNK, METRE, climbChunk } from './worldgen.ts';

/** Drops needed to throw ink at the rival. */
export const INK_COST = 4;
/** Half-width of the tower: beyond it the blob is bounced back. */
export const TOWER = 540;

/* Collision tuning. */
const TOUCH = R * 1.9;
/** Closing speed that knocks a stuck blob off; anything slower is a friendly bump. */
export const KNOCK = 380;
/** Ticks a knocked blob cannot be knocked again, so nobody gets juggled. */
const SAFE = 90;
/** Ticks both ignore each other after a contact: one hit is one hit. */
const REST = 10;

/** Own inputs act 25 ms later: nobody notices, but the rival's phone gets a head start and rewinds less. */
const DELAY = 3;
const SNAP = 4, HISTORY = 64;

const KEYS = ['x', 'y', 'vx', 'vy', 'lx', 'ly', 'nx', 'ny', 'slide', 'charge', 'lock', 'launches', 'pcd', 'stuckT', 'airT', 'ox', 'oy', 'gems', 'dead', 'at', 'cannon', 'lastBody'] as const;
const OWN = ['spent', 'metres', 'safe', 'deadAt'] as const;

/** Everything that belongs to one player; swapped in and out of the simulation. */
export class Fighter {
  x = 0; y = 0; vx = 0; vy = 0; lx = 0; ly = 0; nx = 0; ny = -1; slide = 0; charge = 0; lock = 0; launches = 0; pcd = 0; stuckT = 0; airT = 0; ox = 0; oy = 0; gems = 0;
  dead = false;
  at: Body | null = null; cannon: Cannon | null = null; lastBody: Body | null = null;
  spent = 0; metres = 0; safe = 0; deadAt = -1;
}
function copy(from: Fighter, to: Fighter) {
  const a = from as unknown as Record<string, unknown>, b = to as unknown as Record<string, unknown>;
  for (const k of KEYS) b[k] = a[k];
  for (const k of OWN) b[k] = a[k];
}

/** Both blobs need free sky at the start: whatever hangs low over their heads goes away. */
function clearStart(b: Builder) {
  const s = b.sim, home = s.bodies[0], low = new Set(s.bodies.filter((o) => o !== home && [-110, 110].some((x) => near(o, x, -110, 125))));
  s.bodies = s.bodies.filter((o) => !low.has(o));
  s.hazards = s.hazards.filter((h) => !(h.body && low.has(h.body)) && [-110, 110].every((x) => hyp(h.x - x, h.y + 110) > 200));
}

export interface DuelEvent extends SimEvent { side: number; tick: number }
interface Input { tick: number; side: number; kind: number; dx: number; dy: number; p: number }
interface Snap { tick: number; f: [Fighter, Fighter]; rest: number; bodies: Body[]; bn: number[]; picks: Pick[]; pn: number[] }
interface Shown { side: number; type: string; tick: number; live: boolean }

export class DuelSim {
  sim = new Sim();
  /** Next tick to simulate. */
  tick = 0;
  f: [Fighter, Fighter] = [new Fighter(), new Fighter()];
  side: number;
  /** First tick at which launches are allowed. */
  go: number;
  /** New things to show; the game drains it every frame. */
  out: DuelEvent[] = [];
  /** Rival ticks known completely: nothing before this can change any more. */
  heard = 0;
  /** Diagnostics: rewinds, replayed ticks and forced corrections. */
  stats = { rewinds: 0, replayed: 0, fixes: 0 };
  over = false;
  /** Training: the rival lives on this very phone, so everything is known at once. */
  local = false;
  onChunk: (b: Builder) => void = () => {};
  onDrop: (b: Builder) => void = () => {};

  private seed: number;
  private t0: number;
  private rest = 0;
  private inputs: Input[] = [];
  private mine: Input[] = [];
  private acked = 0;
  private got = 0;
  private snaps: Snap[] = [];
  private shown: Shown[] = [];
  private fixes = new Map<number, number[]>();
  private chunks = new Map<number, Builder>();
  private dyn: Body[] = [];
  private low = 0; private high = -1;
  private gooEnd = 0;

  constructor(seed: number, side: number, ms: number, onChunk?: (b: Builder) => void, onDrop?: (b: Builder) => void) {
    this.seed = seed; this.side = side; this.t0 = -ms / 1000; this.go = Math.ceil(ms / 1000 / STEP);
    if (onChunk) this.onChunk = onChunk;
    if (onDrop) this.onDrop = onDrop;
    this.sim.air = 1;
    this.sim.occupants = this.f;
    this.f.forEach((p, i) => { p.x = p.ox = i ? 110 : -110; p.y = p.oy = -30; });
    this.window();
    this.use(side);
  }

  get time() { return this.t0 + this.tick * STEP; }
  goo() { return this.over ? this.gooEnd : duelGoo(this.time); }
  ammo(side = this.side) { return this.f[side].gems - this.f[side].spent; }
  /** Final for both phones: every rival input up to this tick is known. */
  settled(tick: number) { return this.heard > tick; }

  /* ───────────── registers ───────────── */

  private use(i: number) { const s = this.sim as unknown as Record<string, unknown>, p = this.f[i] as unknown as Record<string, unknown>; for (const k of KEYS) s[k] = p[k]; }
  private keep(i: number) { const s = this.sim as unknown as Record<string, unknown>, p = this.f[i] as unknown as Record<string, unknown>; for (const k of KEYS) p[k] = s[k]; }

  /* ───────────── world window ───────────── */

  /** Chunks appear long before anyone can touch them, so the moment they are added never matters. */
  private window() {
    const top = Math.min(this.f[0].y, this.f[1].y), high = Math.max(this.high, Math.floor(Math.max(0, -top) / CLIMB_CHUNK) + 2);
    const low = Math.max(this.low, Math.floor(Math.max(0, -this.goo()) / CLIMB_CHUNK) - 2);
    if (high === this.high && low === this.low) return;
    for (let i = this.high + 1; i <= high; i++) { const b = climbChunk(i, this.seed); if (!i) clearStart(b); this.chunks.set(i, b); this.onChunk(b); }
    for (let i = this.low; i < low; i++) { const b = this.chunks.get(i); this.chunks.delete(i); if (b) this.onDrop(b); }
    this.high = high; this.low = low;
    const s = this.sim, all = [...this.chunks.values()];
    for (const f of ['bodies', 'hazards', 'lasers', 'picks', 'wells'] as const) (s[f] as unknown[]) = all.flatMap((b) => b.sim[f] as unknown[]);
    this.dyn = s.bodies.filter((b) => b.kind === 'barrel' || b.kind === 'rocket' || b.crumble);
  }

  /* ───────────── history ───────────── */

  private save() {
    const s: Snap = this.snaps.length >= HISTORY ? this.snaps.shift()! : { tick: 0, f: [new Fighter(), new Fighter()], rest: 0, bodies: [], bn: [], picks: [], pn: [] };
    s.tick = this.tick; s.rest = this.rest;
    copy(this.f[0], s.f[0]); copy(this.f[1], s.f[1]);
    s.bodies = this.dyn; s.picks = this.sim.picks;
    let i = 0;
    for (const b of s.bodies) { const n = s.bn; n[i++] = b.x; n[i++] = b.y; n[i++] = b.a; n[i++] = b.vx; n[i++] = b.vy; n[i++] = b.w; n[i++] = +b.off; n[i++] = b.tm; n[i++] = b.st; }
    i = 0;
    for (const p of s.picks) { s.pn[i++] = +p.off; s.pn[i++] = p.tm; }
    this.snaps.push(s);
  }
  private load(s: Snap) {
    this.tick = s.tick; this.rest = s.rest;
    copy(s.f[0], this.f[0]); copy(s.f[1], this.f[1]);
    let i = 0;
    for (const b of s.bodies) { const n = s.bn; b.x = n[i++]; b.y = n[i++]; b.a = n[i++]; b.vx = n[i++]; b.vy = n[i++]; b.w = n[i++]; b.off = !!n[i++]; b.tm = n[i++]; b.st = n[i++]; b.ca = this.sim.cos(b.a); b.sa = this.sim.sin(b.a); }
    i = 0;
    for (const p of s.picks) { p.off = !!s.pn[i++]; p.tm = s.pn[i++]; }
    // The very expression the previous step ended with, down to the last bit.
    this.sim.t = this.t0 + (this.tick - 1) * STEP + STEP;
    this.sim.settle();
  }
  /** Rewinds to the last snapshot not later than `tick`, then replays to the present. */
  private replay(tick: number) {
    const now = this.tick;
    if (tick >= now) return;
    while (this.snaps.length > 1 && this.snaps[this.snaps.length - 1].tick > tick) this.snaps.pop();
    const s = this.snaps[this.snaps.length - 1];
    if (!s) return;
    for (const e of this.shown) if (e.tick >= s.tick) e.live = false;
    this.load(s);
    this.snaps.pop();
    this.stats.rewinds++; this.stats.replayed += now - this.tick;
    while (this.tick < now) this.step();
    this.use(this.side);
  }

  /* ───────────── stepping ───────────── */

  advance(tick: number) {
    while (this.tick < tick) this.step();
    if (this.local) this.heard = this.tick + DELAY;
    this.use(this.side);
  }
  /** An input of the training rival. */
  inject(kind: 0 | 1, dx = 0, dy = 0, p = 0) { this.add({ tick: this.tick + DELAY, side: 1 - this.side, kind, dx, dy, p }); this.trim(); }
  /** Where a launch of the given blob would go. */
  aim(side: number, dx: number, dy: number, p: number, out: Float32Array): number { this.use(side); const n = this.sim.preview(dx, dy, p, out); this.use(this.side); return n; }
  private trim() { const old = this.snaps[0]?.tick ?? 0; if (this.inputs.length > 60) this.inputs = this.inputs.filter((i) => i.tick >= old); }

  private step() {
    const s = this.sim, T = this.tick;
    if (T % SNAP === 0) this.save();
    const fix = this.fixes.get(T);
    if (fix) this.adopt(1 - this.side, fix);
    s.t = this.time;
    for (const i of this.inputs) if (i.tick === T) this.apply(i);
    this.window();
    s.stepWorld(STEP);
    this.collect(-1);
    const goo = this.over ? this.gooEnd : duelGoo(s.t);
    for (let i = 0; i < 2; i++) {
      const p = this.f[i], was = p.dead;
      this.use(i);
      s.stepPlayer(STEP);
      if (!s.dead) {
        if (Math.abs(s.x) > TOWER && !s.at) { s.x = clamp(s.x, -TOWER, TOWER); if (s.vx * s.x > 0) s.vx *= -0.65; }
        if (s.y > goo - 12) { if (this.over) { s.at = null; s.y = goo - 12; s.vy = -900; } else { s.dead = true; s.at = s.cannon = null; } }
      }
      this.keep(i);
      if (p.safe > 0) p.safe--;
      if (p.dead && !was) p.deadAt = T;
      if (!p.dead) p.metres = Math.max(p.metres, Math.floor((-20 - p.y) / METRE));
      this.collect(i);
    }
    this.clash();
    this.tick++;
  }

  private apply(i: Input) {
    const p = this.f[i.side];
    if (p.dead || this.tick < this.go) return;
    if (i.kind === 1) {
      if (this.ammo(i.side) < INK_COST) return;
      p.spent += INK_COST;
      this.show({ type: 'ink', x: p.x, y: p.y, nx: 0, ny: -1, v: 0 }, i.side);
      return;
    }
    this.use(i.side);
    this.sim.launch(i.dx, i.dy, i.p);
    this.keep(i.side);
    this.collect(i.side);
  }

  private collect(side: number) { const e = this.sim.events; for (const q of e) this.show(q, side); e.length = 0; }
  /** Replayed moments that were already shown stay silent, even if they moved by a few ticks. */
  private show(e: SimEvent, side: number) {
    const old = this.shown.find((q) => !q.live && q.side === side && q.type === e.type && Math.abs(q.tick - this.tick) < 16);
    if (old) { old.live = true; old.tick = this.tick; return; }
    this.shown.push({ side, type: e.type, tick: this.tick, live: true });
    if (this.shown.length > 160) this.shown.splice(0, 60);
    this.out.push({ ...e, side, tick: this.tick });
  }

  /* ───────────── blob against blob ───────────── */

  private clash() {
    if (this.rest > 0) { this.rest--; return; }
    const [a, b] = this.f;
    if (a.dead || b.dead || a.cannon || b.cannon || (a.at && b.at) || this.over) return;
    const dx = b.x - a.x, dy = b.y - a.y, d = hyp(dx, dy);
    if (d >= TOUCH) return;
    const nx = d > 0.01 ? dx / d : 1, ny = d > 0.01 ? dy / d : 0;
    const closing = (a.vx - b.vx - this.ground(b, 0) + this.ground(a, 0)) * nx + (a.vy - b.vy - this.ground(b, 1) + this.ground(a, 1)) * ny;
    if (closing <= 0) return;
    this.rest = REST;
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;

    if (!a.at && !b.at) {
      // Mid-air: equal balls trade their head-on speed. A small extra push keeps them from grinding.
      const va = a.vx * nx + a.vy * ny, vb = b.vx * nx + b.vy * ny, push = Math.max(0, 260 - closing) / 2, gap = (TOUCH - d) / 2;
      const ka = vb - va - push, kb = va - vb + push;
      a.vx += nx * ka; a.vy += ny * ka; b.vx += nx * kb; b.vy += ny * kb;
      a.x -= nx * gap; a.y -= ny * gap; b.x += nx * gap; b.y += ny * gap;
      a.charge = Math.max(1, a.charge); b.charge = Math.max(1, b.charge);
      this.show({ type: closing >= KNOCK ? 'clash' : 'bump', x: cx, y: cy, nx, ny, v: closing, id: -1 }, -1);
      return;
    }

    // One flies, one holds on. (mx, my) points from the attacker to the victim.
    const ai = a.at ? 1 : 0, hit = this.f[ai], vic = this.f[1 - ai], k = ai ? -1 : 1, mx = nx * k, my = ny * k;
    hit.x = vic.x - mx * TOUCH; hit.y = vic.y - my * TOUCH;
    hit.charge = Math.max(1, hit.charge);
    if (closing < KNOCK || vic.safe > 0) {
      const back = Math.max(closing * 1.45, closing + 200);
      hit.vx -= mx * back; hit.vy -= my * back;
      this.show({ type: 'bump', x: cx, y: cy, nx: mx, ny: my, v: closing, id: 1 - ai }, -1);
      return;
    }
    // Billiards: the attacker hands over the head-on speed and tends to drop right into the freed spot.
    let ox = mx, oy = my;
    const into = mx * vic.nx + my * vic.ny;
    if (into < 0.25) {
      // Pressed into the surface, the victim squirts out sideways instead of sticking right back.
      const tx = -vic.ny, ty = vic.nx, along = mx * tx + my * ty;
      const way = Math.abs(along) > 0.12 ? Math.sign(along) : Math.sign(hit.vx * tx + hit.vy * ty) || (vic.x > 0 ? -1 : 1) * (Math.sign(tx) || 1);
      ox = tx * way * 0.8 + vic.nx * 0.6; oy = ty * way * 0.8 + vic.ny * 0.6;
    }
    const v = clamp(closing * 0.9 + 120, 520, 980), gx = this.ground(vic, 0), gy = this.ground(vic, 1);
    hit.vx -= mx * closing; hit.vy -= my * closing;
    vic.lastBody = vic.at; vic.at = null; vic.lock = 0.16; vic.stuckT = vic.airT = 0;
    vic.vx = ox * v + gx; vic.vy = oy * v + gy;
    vic.charge = Math.max(1, vic.charge); vic.safe = SAFE;
    this.show({ type: 'clash', x: cx, y: cy, nx: ox, ny: oy, v: closing, id: 1 - ai }, -1);
  }
  /** Speed of the surface a blob holds on to. */
  private ground(p: Fighter, axis: 0 | 1) {
    const b = p.at;
    return b ? (axis ? b.vy + b.w * (p.x - b.x) : b.vx - b.w * (p.y - b.y)) : 0;
  }

  /* ───────────── network ───────────── */

  /** Registers an own input; it takes effect a blink later on both phones. */
  input(kind: 0 | 1, dx = 0, dy = 0, p = 0) {
    const q = (v: number) => Math.round(v * 1e4) / 1e4;
    const i: Input = { tick: this.tick + DELAY, side: this.side, kind, dx: q(dx), dy: q(dy), p: q(p) };
    this.mine.push(i);
    this.add(i);
  }
  private add(i: Input) {
    this.inputs.push(i);
    this.inputs.sort((a, b) => a.tick - b.tick || a.side - b.side);
  }

  /** Every packet repeats all inputs the rival has not confirmed, so losing one costs nothing. */
  packet(round: number, lead: number): DuelPacket {
    let s: number[] = [];
    // Own state at a settled moment: the rival compares it with what they simulated.
    for (let i = this.snaps.length - 1; i >= 0; i--) {
      const q = this.snaps[i], p = q.f[this.side];
      if (q.tick > this.heard) continue;
      if (!p.dead) s = [q.tick, p.x, p.y, p.vx, p.vy, p.at ? 1 : 0, p.charge, p.gems];
      break;
    }
    // Nothing new can be scheduled before tick + DELAY, so that much of the future is already final.
    return { t: 'n', r: round, k: this.tick + DELAY, a: this.got, f: this.acked, q: this.mine.slice(this.acked, this.acked + 40).map((i): PackedInput => [i.tick, i.kind, i.dx, i.dy, i.p]), s, l: Math.round(lead * 10) / 10, m: this.f[this.side].metres };
  }

  receive(m: DuelPacket) {
    if (this.over) return;
    this.acked = Math.max(this.acked, Math.min(m.a, this.mine.length));
    let from = Infinity;
    m.q.forEach(([tick, kind, dx, dy, p], n) => {
      if (m.f + n !== this.got) return;
      this.got++;
      // Older than the kept history: apply as early as possible, the state check will finish the job.
      const at = Math.max(tick, this.snaps[0]?.tick ?? 0);
      this.add({ tick: at, side: 1 - this.side, kind, dx, dy, p });
      from = Math.min(from, at);
    });
    if (m.f <= this.got) this.heard = Math.max(this.heard, m.k);
    if (from < this.tick) this.replay(from);
    this.verify(m.s);
    const old = this.snaps[0]?.tick ?? 0;
    this.trim();
    for (const k of this.fixes.keys()) if (k < old) this.fixes.delete(k);
  }

  /** Safety net: each player is the authority on own position, should the two worlds ever disagree. */
  private verify(s: number[]) {
    if (s.length < 8 || this.fixes.has(s[0])) return;
    const q = this.snaps.find((n) => n.tick === s[0]), p = q?.f[1 - this.side];
    if (!p || (!p.dead && hyp(p.x - s[1], p.y - s[2]) < 3 && !!p.at === !!s[5])) return;
    this.stats.fixes++;
    this.fixes.set(s[0], s);
    this.replay(s[0]);
  }
  private adopt(side: number, s: number[]) {
    const p = this.f[side];
    p.x = p.ox = s[1]; p.y = p.oy = s[2]; p.vx = s[3]; p.vy = s[4]; p.charge = s[6]; p.gems = s[7];
    p.dead = false; p.deadAt = -1; p.at = p.cannon = null;
    if (!s[5]) return;
    let best = R + 10;
    for (const b of this.sim.bodies) {
      if (b.off || !near(b, p.x, p.y, best)) continue;
      const d = closest(b, p.x, p.y);
      if (d < best) { best = d; p.at = b; }
    }
    if (p.at) { const b = p.at, dx = p.x - b.x, dy = p.y - b.y; p.lx = dx * b.ca + dy * b.sa; p.ly = -dx * b.sa + dy * b.ca; p.vx = p.vy = 0; }
  }

  /** The server has decided the round: no more deaths, no more corrections, the survivor may dance. */
  finish() { this.gooEnd = this.goo(); this.over = true; this.sim.immune = true; }
}
