/** The rival sees the same dotted line as a player, looks around for a moment and jumps, sometimes badly. */
import type { Style } from '../net/protocol.ts';
import { TAU, clamp, rng } from '../core/math.ts';
import type { Rng } from '../core/math.ts';
import { INK_COST, TOWER } from './duel.ts';
import type { DuelSim } from './duel.ts';
import { SPIKE } from './shapes.ts';
import { R, closest, laserOn, near } from './sim.ts';

const ANGLES = 36, POWERS = [1, 0.78, 0.55], POINTS = 64;

export class Brain {
  private d: DuelSim; private side: number; private r: Rng;
  private path = new Float32Array(POINTS * 2);
  /** The search is spread over frames: phones have better things to do. */
  private step = 0; private best = -Infinity; private shot: [number, number, number] | null = null;
  private wait = 0.4; private was = false;
  /** Height of the last take-off and how many jumps in a row have led nowhere: a stuck bot gets creative. */
  private from = 0; private stale = 0;

  private style?: Style;
  private skill: number;
  constructor(d: DuelSim, side: number, seed: number, style?: Style, cups = 0) {
    this.d = d; this.side = side; this.r = rng(seed ^ 0x5eed);
    this.style = style; this.skill = style ? clamp(cups / 1000, 0, 1) : 0.6;
  }

  private play(kind: 0 | 1, x = 0, y = 0, p = 0) {
    if (this.side === this.d.side) this.d.input(kind, x, y, p);
    else this.d.inject(kind, x, y, p);
  }

  think(dt: number) {
    const { d } = this, me = d.f[this.side], foe = d.f[1 - this.side];
    if (d.over || me.dead || d.tick < d.go) return;
    const free = !me.at && !me.cannon, can = !!me.at || !!me.cannon || (free && me.charge > 0 && me.vy > 60);
    if (!can) { this.was = false; return; }
    if (!this.was) {
      this.was = true; this.reset();
      // Waits for a rival who is behind and hurries after one who is ahead; the goo hurries everybody.
      const lead = me.metres - foe.metres, hot = d.goo() - me.y < 380;
      this.wait = free ? 0.08 + this.r() * 0.2 : clamp(0.5 + lead * 0.05 + this.r() * 0.6, 0.28, 1.7) * (hot ? 0.45 : 1);
      if (this.style) this.wait *= (1.45 - this.skill * 0.7) * (this.style === 'swift' ? 0.72 : this.style === 'precise' ? 1.18 : 1);
    }
    this.wait -= dt;
    for (let i = 0; i < 8; i++) this.look();
    if (this.wait > 0 || this.step < ANGLES * POWERS.length) return;
    if (d.ammo(this.side) >= INK_COST && this.r() < (this.style === 'ink' ? 0.88 : 0.35)) this.play(1);
    const s = this.shot;
    this.was = false;
    if (!s) return;
    const error = this.style ? (0.38 - this.skill * 0.3) * (this.style === 'precise' ? 0.65 : 1) : 0.13;
    const a = Math.atan2(s[1], s[0]) + (this.r() - 0.5) * error, p = clamp(s[2] * (0.95 + this.r() * 0.1), 0.05, 1);
    this.play(0, Math.cos(a), Math.sin(a), p);
  }
  private reset() {
    const y = this.d.f[this.side].y;
    if (this.d.f[this.side].at) { this.stale = y < this.from - 40 ? 0 : this.stale + 1; this.from = y; }
    this.step = 0; this.best = -Infinity; this.shot = null; }

  private look() {
    if (this.step >= ANGLES * POWERS.length) return;
    const k = this.step++, { d, path } = this, me = d.f[this.side], a = ((k % ANGLES) / ANGLES) * TAU, p = POWERS[Math.floor(k / ANGLES)];
    const dx = Math.cos(a), dy = Math.sin(a);
    if (me.at && dx * me.nx + dy * me.ny < 0.1) return;
    const n = d.aim(this.side, dx, dy, p, path), x = path[n * 2 - 2], y = path[n * 2 - 1];
    let score = (me.y - y) + this.r() * (60 + this.stale * 260);
    if (Math.abs(x) > TOWER) score -= 400;
    // Never landing within sight is a leap of faith; good only when there is nothing else.
    if (n >= POINTS) score -= this.style === 'bold' ? 120 : 700;
    else for (const b of d.sim.bodies) if (!b.off && near(b, x, y, R + 6) && closest(b, x, y) < R + 8) { if (b.kind === 'mushroom') score -= 250; else if (this.sharp(b, x, y)) score -= 5000; }
    for (let i = 0; i < n; i += 2) {
      const X = path[i * 2], Y = path[i * 2 + 1];
      for (const h of d.sim.hazards) if (Math.hypot(h.x - X, h.y - Y) < h.r + R + 24) score -= 260;
      for (const l of d.sim.lasers) if (Math.abs(l.y1 - Y) < 30 && laserOn(l, d.sim.t + i / 60)) score -= 260;
    }
    if (y > d.goo() - 120) score -= 3000;
    if (score > this.best) { this.best = score; this.shot = [dx, dy, p]; }
  }
  /** Is the surface next to the point covered with spikes? */
  private sharp(b: Parameters<typeof closest>[0], x: number, y: number) {
    let least = Infinity, mat = 0;
    const px = (x - b.x) * b.ca + (y - b.y) * b.sa, py = -(x - b.x) * b.sa + (y - b.y) * b.ca;
    for (let i = 0; i < b.n; i++) {
      const j = (i + 1) % b.n, mx = (b.pts[i * 2] + b.pts[j * 2]) / 2, my = (b.pts[i * 2 + 1] + b.pts[j * 2 + 1]) / 2, q = Math.hypot(mx - px, my - py);
      if (q < least) { least = q; mat = b.mats[i]; }
    }
    return mat === SPIKE;
  }
}
/** Names for the training rival: honest ones, nobody should take it for a person. */
export const BOT_NAMES: [string, string][] = [['Бот Клей', 'Glue Bot'], ['Бот Липучка', 'Sticky Bot'], ['Бот Пластилин', 'Putty Bot'], ['Бот Жвачка', 'Gum Bot']];
export const BOT_LOOKS = [['lime', 'cone', ''], ['peach', 'cap', ''], ['grape', 'prop', 'bubble'], ['bubble', 'egg', '']];
