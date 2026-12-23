/**
 * Deterministic game simulation. No DOM, no rendering: the browser, the level
 * solver and the tests all run exactly this code at a fixed 120 Hz step.
 */
import { dcos, dexp, dsin, hyp } from '../core/dmath.ts';
import { TAU, clamp } from '../core/math.ts';
import { BOUNCE, ICE, ROCK, SPIKE } from './shapes.ts';
import type { Mat } from './shapes.ts';

export const STEP = 1 / 120;
export const R = 26;
export const MIN_V = 300;
export const MAX_V = 1180;
const TERMINAL = 1750;

export interface Move { dx: number; dy: number; T: number; ph: number }
export type Kind = 'solid' | 'barrel' | 'rocket' | 'mushroom';

export interface Body {
  kind: Kind;
  pts: Float32Array;
  mats: Uint8Array;
  n: number;
  /** Local bounds. */
  x0: number; y0: number; x1: number; y1: number; br: number;
  crumble: boolean;
  biome: number;
  seed: number;
  move?: Move;
  spin: number;
  swing: number; swingT: number;
  hx: number; hy: number; ha: number;
  x: number; y: number; a: number; ca: number; sa: number;
  px: number; py: number; pa: number;
  vx: number; vy: number; w: number;
  /** Crumbled or exploded: neither visible nor solid. */
  off: boolean;
  tm: number;
  st: number;
  /** Renderer-owned data. */
  gfx?: unknown;
}

export interface Hazard { kind: 'saw' | 'crawler'; x: number; y: number; r: number; hx: number; hy: number; move?: Move; body?: Body; speed: number; ph: number; a: number }
export interface Laser { x1: number; y1: number; x2: number; y2: number; T: number; on: number; ph: number }
export interface Pick { kind: 'gem' | 'orb' | 'crystal' | 'power'; x: number; y: number; r: number; off: boolean; tm: number; id: number; power?: number }
export interface Cannon { x: number; y: number; a0: number; sweep: number; T: number; a: number; cd: number }
export interface Portal { x: number; y: number; to: number }
export interface Well { x: number; y: number; r: number; g: number }
/** `still`: weaker gravity rather than a draught, nothing to see. */
export interface Wind { x: number; y: number; w: number; h: number; fx: number; fy: number; still?: boolean }

export type EventType = 'stick' | 'launch' | 'air' | 'bounce' | 'gem' | 'orb' | 'crystal' | 'die' | 'win' | 'portal' | 'cannon' | 'fire' | 'ignite' | 'boom' | 'crack' | 'crumble' | 'clash' | 'bump' | 'ink' | 'power' | 'saved' | 'zone' | 'rest' | 'erupt' | 'thaw' | 'blast';
export interface SimEvent { type: EventType; x: number; y: number; nx: number; ny: number; v: number; body?: Body; id?: number }

const PLAYER_KEYS = ['x', 'y', 'vx', 'vy', 'lx', 'ly', 'nx', 'ny', 'slide', 'charge', 'lock', 'launches', 'pcd', 'stuckT', 'airT'] as const;
export interface Snapshot { t: number; p: number[]; at: number; cn: number; lb: number; b: number[]; k: number[]; c: number[] }

/** Result registers of `closest`; reused to avoid allocations in the hot loop. */
const hit = { nx: 0, ny: 0, cx: 0, cy: 0, e: 0 };

/** Signed distance from a world point to the body outline; fills `hit` with world normal/contact. */
export function closest(b: Body, wx: number, wy: number): number {
  const dx = wx - b.x, dy = wy - b.y;
  const px = dx * b.ca + dy * b.sa, py = -dx * b.sa + dy * b.ca;
  const p = b.pts, n = b.n;
  let best = 1e18, bx = 0, by = 0, be = 0, inside = false;
  let ax = p[n * 2 - 2], ay = p[n * 2 - 1];
  for (let i = 0; i < n; i++) {
    const cx = p[i * 2], cy = p[i * 2 + 1];
    const ex = cx - ax, ey = cy - ay;
    let t = ((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = ax + ex * t, qy = ay + ey * t;
    const d = (px - qx) * (px - qx) + (py - qy) * (py - qy);
    if (d < best) { best = d; bx = qx; by = qy; be = i === 0 ? n - 1 : i - 1; }
    if (cy > py !== ay > py && px < ((ax - cx) * (py - cy)) / (ay - cy) + cx) inside = !inside;
    ax = cx; ay = cy;
  }
  const d = Math.sqrt(best) || 1e-6;
  let nx = (px - bx) / d, ny = (py - by) / d;
  if (inside) { nx = -nx; ny = -ny; }
  hit.nx = nx * b.ca - ny * b.sa; hit.ny = nx * b.sa + ny * b.ca;
  hit.cx = b.x + bx * b.ca - by * b.sa; hit.cy = b.y + bx * b.sa + by * b.ca;
  hit.e = be;
  return inside ? -d : d;
}

/** Cheap rejection: is the point within `m` of the local bounds? */
export function near(b: Body, wx: number, wy: number, m: number) {
  const dx = wx - b.x, dy = wy - b.y;
  if (dx * dx + dy * dy > (b.br + m) * (b.br + m)) return false;
  const px = dx * b.ca + dy * b.sa, py = -dx * b.sa + dy * b.ca;
  return px > b.x0 - m && px < b.x1 + m && py > b.y0 - m && py < b.y1 + m;
}

export interface BodyOpts {
  kind?: Kind; mat?: Mat; crumble?: boolean; move?: Partial<Move> & { T: number }; spin?: number; swing?: number; swingT?: number;
  biome?: number; seed?: number;
  /** Surface patches: [side, from, to, material], fractions run left→right / top→bottom. */
  patch?: [side: 't' | 'b' | 'l' | 'r', from: number, to: number, mat: Mat][];
}

export function makeBody(pts: Float32Array, x: number, y: number, a = 0, o: BodyOpts = {}): Body {
  const n = pts.length / 2;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, br = 0;
  for (let i = 0; i < n; i++) {
    const px = pts[i * 2], py = pts[i * 2 + 1];
    x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
    br = Math.max(br, hyp(px, py));
  }
  const mats = new Uint8Array(n).fill(o.mat ?? ROCK);
  for (const [side, f, t, m] of o.patch ?? []) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ex = pts[j * 2] - pts[i * 2], ey = pts[j * 2 + 1] - pts[i * 2 + 1], l = hyp(ex, ey);
      const nx = ey / l, ny = -ex / l;
      const facing = side === 't' ? -ny : side === 'b' ? ny : side === 'l' ? -nx : nx;
      if (facing < 0.72) continue;
      const mx = (pts[i * 2] + pts[j * 2]) / 2, my = (pts[i * 2 + 1] + pts[j * 2 + 1]) / 2;
      const u = side === 't' || side === 'b' ? (mx - x0) / (x1 - x0) : (my - y0) / (y1 - y0);
      if (u >= f && u <= t) mats[i] = m;
    }
  }
  return {
    kind: o.kind ?? 'solid', pts, mats, n, x0, y0, x1, y1, br, crumble: !!o.crumble, biome: o.biome ?? 0, seed: o.seed ?? 1,
    move: o.move ? { dx: 0, dy: 0, ph: 0, ...o.move } : undefined, spin: o.spin ?? 0, swing: o.swing ?? 0, swingT: o.swingT ?? 4,
    hx: x, hy: y, ha: a, x, y, a, ca: dcos(a), sa: dsin(a), px: x, py: y, pa: a, vx: 0, vy: 0, w: 0, off: false, tm: 0, st: 0,
  };
}

export const laserOn = (l: Laser, t: number) => (((t / l.T + l.ph) % 1) + 1) % 1 < l.on;

export class Sim {
  t = 0;
  bodies: Body[] = [];
  hazards: Hazard[] = [];
  lasers: Laser[] = [];
  picks: Pick[] = [];
  cannons: Cannon[] = [];
  portals: Portal[] = [];
  wells: Well[] = [];
  winds: Wind[] = [];
  goal: { x: number; y: number } | null = null;
  gravity = 1500;
  /** Mid-air launches granted on every take-off (open world and climb). */
  air = 0;
  killY = 1e9;
  dead = false;
  won = false;
  gems = 0;
  events: SimEvent[] = [];
  silent = false;
  /** Climb powers: hits to survive, seconds of being untouchable, seconds of rocket flight. */
  shield = 0; guard = 0; boost = 0;
  /** Nothing kills any more: the round is decided. */
  immune = false;
  /** Everyone a returning platform must not trap; defaults to the only player. */
  occupants: { x: number; y: number }[] = [this];
  readonly sin = dsin;
  readonly cos = dcos;

  x = 0; y = 0; vx = 0; vy = 0;
  ox = 0; oy = 0;
  at: Body | null = null;
  /** Just came back to life here. */
  grip = false;
  cannon: Cannon | null = null;
  lastBody: Body | null = null;
  lx = 0; ly = 0;
  /** World contact normal while attached. */
  nx = 0; ny = -1;
  slide = 0; charge = 0; lock = 0; launches = 0; pcd = 0; stuckT = 0; airT = 0;

  spawn(x: number, y: number) {
    this.x = this.ox = x; this.y = this.oy = y;
    this.vx = this.vy = this.slide = this.charge = this.lock = this.pcd = this.stuckT = this.airT = 0;
    this.at = this.cannon = this.lastBody = null;
    this.dead = this.won = this.grip = false;
  }

  /** Puts a resting blob on the surface of a block without any landing; even ice does not let it slip before the first jump. */
  hold(b: Body, nx: number, ny: number) {
    const dx = this.x - b.x, dy = this.y - b.y;
    this.at = b; this.nx = nx; this.ny = ny; this.grip = true;
    this.lx = dx * b.ca + dy * b.sa; this.ly = -dx * b.sa + dy * b.ca;
  }

  private emit(type: EventType, x: number, y: number, nx = 0, ny = 0, v = 0, body?: Body, id?: number) {
    if (!this.silent) this.events.push({ type, x, y, nx, ny, v, body, id });
  }

  gravityAt(x: number, y: number, out: { x: number; y: number }) {
    out.x = 0; out.y = this.gravity;
    for (const w of this.wells) {
      const dx = w.x - x, dy = w.y - y, d = hyp(dx, dy);
      if (d < w.r) { out.x = (dx / d) * w.g; out.y = (dy / d) * w.g; break; }
    }
    for (const w of this.winds)
      if (Math.abs(x - w.x) < w.w / 2 && Math.abs(y - w.y) < w.h / 2) { out.x += w.fx; out.y += w.fy; }
  }
  private g = { x: 0, y: 0 };

  canLaunch() { return !this.dead && !this.won && (!!this.at || !!this.cannon || this.charge > 0); }

  /** Launch along a unit vector; power 0..1. */
  launch(dx: number, dy: number, power: number): boolean {
    if (!this.canLaunch()) return false;
    const v = MIN_V + (MAX_V - MIN_V) * clamp(power, 0, 1);
    if (this.cannon) {
      const c = this.cannon;
      dx = dcos(c.a); dy = dsin(c.a);
      this.vx = dx * 1480; this.vy = dy * 1480;
      this.x = c.x + dx * 74; this.y = c.y + dy * 74;
      c.cd = 0.5; this.cannon = null;
      this.emit('fire', this.x, this.y, dx, dy, 1480);
    } else if (this.at) {
      const b = this.at;
      // Launching into the wall would just re-stick: bend the shot along the surface instead.
      const dn = dx * this.nx + dy * this.ny;
      if (dn < 0.16) {
        dx += this.nx * (0.16 - dn); dy += this.ny * (0.16 - dn);
        const l = hyp(dx, dy) || 1; dx /= l; dy /= l;
      }
      const rx = this.x - b.x, ry = this.y - b.y;
      const f = b.kind === 'rocket' ? 0.6 : 0.5;
      this.vx = dx * v + (b.vx - b.w * ry) * f; this.vy = dy * v + (b.vy + b.w * rx) * f;
      if (b.kind === 'barrel') { b.vx -= dx * v * 0.32; b.vy -= dy * v * 0.32; b.w -= (rx * dy - ry * dx) * v * 0.00006; }
      this.at = null; this.lastBody = b; this.lock = 0.12;
      this.emit('launch', this.x, this.y, dx, dy, v, b);
    } else {
      this.charge--;
      this.vx = dx * v; this.vy = dy * v;
      this.launches++;
      this.emit('air', this.x, this.y, dx, dy, v);
      return true;
    }
    this.launches++;
    this.charge = this.air;
    this.stuckT = this.airT = 0;
    return true;
  }

  /** Moving platforms are pure functions of time, which makes rewinding them trivial. */
  private pose(b: Body) {
    if (b.move) {
      const m = b.move, ph = (this.t / m.T + m.ph) * TAU, k = 0.5 - 0.5 * dcos(ph), dk = (Math.PI / m.T) * dsin(ph);
      b.x = b.hx + m.dx * k; b.y = b.hy + m.dy * k; b.vx = m.dx * dk; b.vy = m.dy * dk;
    }
    if (b.spin) { b.a = b.ha + b.spin * this.t; b.w = b.spin; }
    if (b.swing) { const f = TAU / b.swingT; b.a = b.ha + b.swing * dsin(f * this.t); b.w = b.swing * f * dcos(f * this.t); }
  }
  /** Puts every platform where it belongs at the current time, after a rewind. */
  settle() {
    for (const b of this.bodies) if (b.move || b.spin || b.swing) { this.pose(b); b.ca = dcos(b.a); b.sa = dsin(b.a); }
    for (const c of this.cannons) c.a = c.a0 + c.sweep * dsin((this.t / c.T) * TAU);
  }

  private moveBody(b: Body, dt: number) {
    b.px = b.x; b.py = b.y; b.pa = b.a;
    if (b.crumble && b.tm > 0) {
      b.tm -= dt;
      if (b.tm <= 0) {
        if (!b.off) { b.off = true; b.tm = 2.6; this.emit('crumble', b.x, b.y, 0, 0, 0, b); }
        else if (this.occupants.some((p) => near(b, p.x, p.y, R + 4))) b.tm = 0.2;
        else { b.off = false; b.tm = 0; }
      }
    }
    if (b.kind === 'barrel') {
      const k = dexp(-0.9 * dt);
      b.vx = b.vx * k + (b.hx - b.x) * 0.9 * dt; b.vy = b.vy * k + (b.hy - b.y) * 0.9 * dt;
      b.w = b.w * k + (b.ha - b.a) * 1.6 * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.a += b.w * dt;
    } else if (b.kind === 'rocket') {
      if (b.st === 1) {
        b.tm += dt;
        if (b.tm > 0.28) {
          const s = Math.min(720, hyp(b.vx, b.vy) + 1500 * dt);
          b.vx = dcos(b.ha) * s; b.vy = dsin(b.ha) * s;
          b.x += b.vx * dt; b.y += b.vy * dt;
          let crash = b.tm > 2.8;
          for (const o of this.bodies)
            if (o !== b && !o.off && near(o, b.x, b.y, 50) && closest(o, b.x, b.y) < 44) { crash = true; break; }
          if (crash) {
            this.emit('boom', b.x, b.y, 0, 0, 0, b);
            b.off = true; b.st = 2; b.tm = 1.4; b.vx = b.vy = 0;
          }
        }
      } else if (b.st === 2) {
        b.tm -= dt;
        if (b.tm <= 0) { b.off = false; b.st = 0; b.tm = 0; b.x = b.px = b.hx; b.y = b.py = b.hy; }
      }
    } else this.pose(b);
    if (b.a !== b.pa) { b.ca = dcos(b.a); b.sa = dsin(b.a); }
  }

  private die(nx = 0, ny = -1) {
    if (this.dead || this.won || this.immune || this.guard > 0 || this.boost > 0) return;
    if (this.shield > 0) {
      this.shield--; this.guard = 1.2;
      this.at = this.cannon = this.lastBody = null; this.charge = this.air + 1; this.airT = 0;
      this.vx = nx * 520; this.vy = Math.min(ny * 520, 0) - 520;
      this.emit('saved', this.x, this.y, nx, ny);
      return;
    }
    this.dead = true; this.at = this.cannon = null;
    this.emit('die', this.x, this.y, nx, ny, hyp(this.vx, this.vy));
  }

  private attach(b: Body, v: number) {
    const dx = this.x - b.x, dy = this.y - b.y;
    this.lx = dx * b.ca + dy * b.sa; this.ly = -dx * b.sa + dy * b.ca;
    this.slide = -this.vx * this.ny + this.vy * this.nx;
    this.at = b; this.grip = false; this.stuckT = 0; this.airT = 0; this.charge = 0;
    if (b.kind === 'barrel') {
      b.vx += this.vx * 0.42; b.vy += this.vy * 0.42;
      b.w += clamp((dx * this.vy - dy * this.vx) * 0.00004, -2.4, 2.4);
    }
    if (b.kind === 'rocket' && b.st === 0) { b.st = 1; b.tm = 0; this.emit('ignite', b.x, b.y, 0, 0, 0, b); }
    if (b.crumble && b.tm <= 0) { b.tm = 0.95; this.emit('crack', b.x, b.y, 0, 0, 0, b); }
    this.emit('stick', hit.cx, hit.cy, this.nx, this.ny, v, b);
    this.vx = this.vy = 0;
  }

  /** Handles touching a body; returns true when the flight was interrupted. */
  private touch(b: Body, d: number): boolean {
    const nx = hit.nx, ny = hit.ny, mat = b.mats[hit.e];
    if (mat === SPIKE) {
      if (d < R + 8) this.die(nx, ny);
      // Untouchable for a moment: spikes push instead of killing.
      if (this.guard > 0 && d < R + 8) {
        const vn = this.vx * nx + this.vy * ny;
        this.x = hit.cx + nx * (R + 8); this.y = hit.cy + ny * (R + 8);
        if (vn < 300) { this.vx += nx * (300 - vn); this.vy += ny * (300 - vn); }
      }
      return this.dead;
    }
    if (d >= R) return false;
    this.x = hit.cx + nx * R; this.y = hit.cy + ny * R;
    const rx = this.x - b.x, ry = this.y - b.y;
    const bvx = b.vx - b.w * ry, bvy = b.vy + b.w * rx;
    const vn = (this.vx - bvx) * nx + (this.vy - bvy) * ny;
    if (mat === BOUNCE) {
      let ux = nx, uy = ny, s = clamp(-vn * 1.02, 760, 1250);
      if (b.kind === 'mushroom') {
        ux = b.sa; uy = -b.ca; s = 1240;
        if (nx * ux + ny * uy < 0.15) { ux = nx; uy = ny; s = 520; }
      }
      const tx = -uy, ty = ux, vt = (this.vx * tx + this.vy * ty) * (b.kind === 'mushroom' ? 0.45 : 0.92);
      this.vx = ux * s + tx * vt; this.vy = uy * s + ty * vt;
      this.charge = Math.max(this.charge, this.air);
      this.emit('bounce', hit.cx, hit.cy, ux, uy, s, b);
      return false;
    }
    this.nx = nx; this.ny = ny;
    this.attach(b, Math.max(0, -vn));
    return true;
  }

  step(dt = STEP) { this.stepWorld(dt); this.stepPlayer(dt); }

  /** Platforms, hazards and everything else both players share. */
  stepWorld(dt: number) {
    this.t += dt;
    for (const b of this.bodies) this.moveBody(b, dt);
    for (const h of this.hazards) {
      if (h.body) this.crawl(h);
      else {
        const m = h.move;
        if (m) { const k = 0.5 - 0.5 * dcos((this.t / m.T + m.ph) * TAU); h.x = h.hx + m.dx * k; h.y = h.hy + m.dy * k; }
        h.a += dt * 7;
      }
    }
    for (const c of this.cannons) { c.a = c.a0 + c.sweep * dsin((this.t / c.T) * TAU); if (c.cd > 0) c.cd -= dt; }
    for (const p of this.picks) if (p.off && p.kind === 'orb' && (p.tm -= dt) <= 0) p.off = false;
  }

  stepPlayer(dt: number) {
    this.ox = this.x; this.oy = this.y;
    if (this.dead || this.won) return;
    if (this.lock > 0) this.lock -= dt;
    if (this.pcd > 0) this.pcd -= dt;
    if (this.guard > 0) this.guard -= dt;
    if (this.boost > 0) {
      // Straight up through everything, back to the middle of the tower.
      this.boost -= dt; this.at = this.cannon = this.lastBody = null; this.charge = 0; this.airT = 0;
      this.vx = -this.x * 1.4; this.vy = -1500; this.x += this.vx * dt; this.y += this.vy * dt;
      if (this.boost <= 0) { this.vx = 0; this.vy = -640; this.guard = 0.9; this.charge = this.air + 1; }
      this.interact();
      return;
    }

    if (this.cannon) { this.x = this.cannon.x; this.y = this.cannon.y; this.stuckT += dt; }
    else if (this.at) this.ride(dt);
    else this.fly(dt);
    if (this.dead) return;
    this.interact();
  }

  private ride(dt: number) {
    const b = this.at!;
    this.stuckT += dt;
    if (b.off) {
      this.at = null; this.charge = this.air;
      if (b.kind === 'rocket') { this.lastBody = null; this.vx = -dcos(b.ha) * 260; this.vy = -dsin(b.ha) * 260 - 460; }
      else { this.vx = b.vx; this.vy = b.vy; }
      return;
    }
    this.x = b.x + this.lx * b.ca - this.ly * b.sa; this.y = b.y + this.lx * b.sa + this.ly * b.ca;
    closest(b, this.x, this.y);
    this.nx = hit.nx; this.ny = hit.ny;
    if (b.mats[hit.e] === SPIKE) { this.die(this.nx, this.ny); return; }
    if (b.mats[hit.e] === ICE && !this.grip) {
      this.gravityAt(this.x, this.y, this.g);
      const tx = -this.ny, ty = this.nx, gl = hyp(this.g.x, this.g.y) || 1;
      this.slide = clamp((this.slide + (this.g.x * tx + this.g.y * ty) * 0.8 * dt) * dexp(-0.9 * dt), -620, 620);
      const ang = (this.nx * this.g.x + this.ny * this.g.y) / gl;
      if (ang > 0.3) { this.detach(b, tx * this.slide, ty * this.slide); return; }
      this.x += tx * this.slide * dt; this.y += ty * this.slide * dt;
      closest(b, this.x, this.y);
      this.nx = hit.nx; this.ny = hit.ny;
      this.x = hit.cx + this.nx * R; this.y = hit.cy + this.ny * R;
      const dx = this.x - b.x, dy = this.y - b.y;
      this.lx = dx * b.ca + dy * b.sa; this.ly = -dx * b.sa + dy * b.ca;
    } else this.slide = 0;
    // A moving platform may press the blob into something else: hop over to it.
    if (this.lock <= 0)
      for (const o of this.bodies) {
        if (o === b || o.off || !near(o, this.x, this.y, R)) continue;
        const d = closest(o, this.x, this.y);
        if (d < R * 0.4 || (d < R && o.mats[hit.e] === SPIKE)) {
          this.lock = 0.3; this.at = null; this.vx = this.vy = 0;
          this.touch(o, d);
          return;
        }
      }
  }

  private detach(b: Body, vx: number, vy: number) {
    this.at = null; this.lastBody = b; this.lock = 0.1; this.vx = vx + b.vx; this.vy = vy + b.vy; this.charge = this.air;
  }

  private fly(dt: number) {
    this.airT += dt;
    this.gravityAt(this.x, this.y, this.g);
    this.vx += this.g.x * dt; this.vy += this.g.y * dt;
    const s = hyp(this.vx, this.vy);
    if (s > TERMINAL) { this.vx *= TERMINAL / s; this.vy *= TERMINAL / s; }
    this.x += this.vx * dt; this.y += this.vy * dt;
    for (const b of this.bodies) {
      if (b.off || (b === this.lastBody && this.lock > 0) || !near(b, this.x, this.y, R + 8)) continue;
      const d = closest(b, this.x, this.y);
      if (d < R + 8 && this.touch(b, d)) return;
    }
    if (this.y > this.killY) this.die(0, -1);
  }

  private crawl(h: Hazard) {
    const b = h.body!, n = b.n;
    const u = ((((this.t * h.speed) / 26 / n + h.ph) % 1) + 1) % 1 * n;
    const i = Math.floor(u) % n, j = (i + 1) % n, f = u - Math.floor(u);
    const x = b.pts[i * 2] + (b.pts[j * 2] - b.pts[i * 2]) * f, y = b.pts[i * 2 + 1] + (b.pts[j * 2 + 1] - b.pts[i * 2 + 1]) * f;
    const p = (i + n - 1) % n, q = (j + 1) % n;
    const tx = b.pts[q * 2] - b.pts[p * 2], ty = b.pts[q * 2 + 1] - b.pts[p * 2 + 1], l = hyp(tx, ty);
    const ex = x + (ty / l) * 18, ey = y - (tx / l) * 18;
    h.x = b.x + ex * b.ca - ey * b.sa; h.y = b.y + ex * b.sa + ey * b.ca;
    h.a = Math.atan2(ty, tx) + b.a;
  }

  private interact() {
    const x = this.x, y = this.y;
    for (const h of this.hazards) {
      if (h.body?.off) continue;
      const d = h.r + R * 0.72, dx = x - h.x, dy = y - h.y;
      if (dx * dx + dy * dy < d * d) { const l = hyp(dx, dy) || 1; this.die(dx / l, dy / l); return; }
    }
    for (const l of this.lasers) {
      if (!laserOn(l, this.t)) continue;
      const ex = l.x2 - l.x1, ey = l.y2 - l.y1, k = clamp(((x - l.x1) * ex + (y - l.y1) * ey) / (ex * ex + ey * ey), 0, 1);
      if (hyp(x - l.x1 - ex * k, y - l.y1 - ey * k) < R * 0.7 + 5) { this.die(0, -1); return; }
    }
    for (const p of this.picks) {
      if (p.off) continue;
      const d = p.r + R, dx = x - p.x, dy = y - p.y;
      if (dx * dx + dy * dy > d * d) continue;
      if (p.kind === 'orb') {
        if (this.at || this.cannon || this.charge > this.air) continue;
        this.charge = this.air + 1; p.off = true; p.tm = 2.6;
      } else { p.off = true; if (p.kind === 'gem') this.gems++; }
      if (p.kind === 'power') for (const q of this.picks) if (q.kind === 'power' && q.y === p.y) q.off = true;
      this.emit(p.kind, p.x, p.y, 0, 0, 0, undefined, p.kind === 'power' ? p.power : p.id);
    }
    if (!this.at && !this.cannon && this.boost <= 0) {
      for (const c of this.cannons)
        if (c.cd <= 0 && hyp(x - c.x, y - c.y) < 40 + R) {
          this.cannon = c; this.vx = this.vy = 0; this.stuckT = 0; this.charge = 0;
          this.emit('cannon', c.x, c.y);
          break;
        }
      if (this.pcd <= 0)
        for (const p of this.portals)
          if (hyp(x - p.x, y - p.y) < 44 + R * 0.4) {
            const q = this.portals[p.to];
            this.emit('portal', p.x, p.y, q.x, q.y);
            this.x = this.ox = q.x; this.y = this.oy = q.y; this.pcd = 0.6;
            break;
          }
    }
    if (this.goal && hyp(x - this.goal.x, y - this.goal.y) < 56 + R * 0.5) {
      this.won = true; this.at = this.cannon = null;
      this.emit('win', this.goal.x, this.goal.y);
    }
  }

  save(): Snapshot {
    const b: number[] = [];
    for (const o of this.bodies)
      if (o.kind === 'barrel' || o.kind === 'rocket' || o.crumble) b.push(o.x, o.y, o.a, o.vx, o.vy, o.w, +o.off, o.tm, o.st);
    const k: number[] = [];
    for (const p of this.picks) k.push(+p.off, p.tm);
    return {
      t: this.t, p: PLAYER_KEYS.map((q) => this[q]), at: this.at ? this.bodies.indexOf(this.at) : -1,
      cn: this.cannon ? this.cannons.indexOf(this.cannon) : -1, lb: this.lastBody ? this.bodies.indexOf(this.lastBody) : -1,
      b, k, c: this.cannons.map((c) => c.cd),
    };
  }

  load(s: Snapshot) {
    this.t = s.t; this.dead = this.won = false;
    PLAYER_KEYS.forEach((q, i) => { this[q] = s.p[i]; });
    this.at = this.bodies[s.at] ?? null; this.cannon = this.cannons[s.cn] ?? null; this.lastBody = this.bodies[s.lb] ?? null;
    let i = 0;
    for (const o of this.bodies)
      if (o.kind === 'barrel' || o.kind === 'rocket' || o.crumble) {
        o.x = s.b[i++]; o.y = s.b[i++]; o.a = s.b[i++]; o.vx = s.b[i++]; o.vy = s.b[i++]; o.w = s.b[i++];
        o.off = !!s.b[i++]; o.tm = s.b[i++]; o.st = s.b[i++]; o.ca = dcos(o.a); o.sa = dsin(o.a);
      }
    this.picks.forEach((p, j) => { p.off = !!s.k[j * 2]; p.tm = s.k[j * 2 + 1]; });
    this.cannons.forEach((c, j) => { c.cd = s.c[j]; });
  }

  /** Dotted-line preview for a launch from the current position. */
  preview(dx: number, dy: number, power: number, out: Float32Array): number {
    const v = MIN_V + (MAX_V - MIN_V) * clamp(power, 0, 1);
    if (this.at) {
      const dn = dx * this.nx + dy * this.ny;
      if (dn < 0.16) { dx += this.nx * (0.16 - dn); dy += this.ny * (0.16 - dn); const l = hyp(dx, dy) || 1; dx /= l; dy /= l; }
    }
    let x = this.x, y = this.y, vx = dx * v, vy = dy * v;
    const n = out.length / 2, h = 1 / 60, g = { x: 0, y: 0 };
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 2; k++) { this.gravityAt(x, y, g); vx += g.x * h; vy += g.y * h; x += vx * h; y += vy * h; }
      out[i * 2] = x; out[i * 2 + 1] = y;
      for (const b of this.bodies)
        if (!b.off && !(b === this.at && i < 2) && near(b, x, y, R) && closest(b, x, y) < R) return i + 1;
    }
    return n;
  }
}
