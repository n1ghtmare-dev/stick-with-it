/** Tiny DSL used by the hand-made levels and by the procedural worlds. */
import { dcos, dsin } from '../core/dmath.ts';
import { BOUNCE, ICE, SPIKE, box, ngon, outline, slab } from './shapes.ts';
import { Sim, makeBody } from './sim.ts';
import type { Body, BodyOpts, Move, Pick } from './sim.ts';

export interface Label { x: number; y: number; ru: string; en: string; size: number; rot: number }
export interface Hint { x: number; y: number; a: number }
type Mv = Partial<Move> & { T: number };
type Isle = BodyOpts & { rot?: number; round?: number };
const rad = (deg = 0) => (deg * Math.PI) / 180;

export class Builder {
  sim: Sim;
  labels: Label[] = [];
  hints: Hint[] = [];
  biome: number;
  /** The resting place, if this piece of the climb has one. */
  rest: Body | null = null;
  private seed: number;

  constructor(biome: number, seed: number, sim = new Sim()) { this.biome = biome; this.seed = seed; this.sim = sim; }

  private add(b: Body) { this.sim.bodies.push(b); return b; }
  private next() { return ++this.seed; }

  start(x: number, y: number) { this.sim.spawn(x, y); }
  goal(x: number, y: number) { this.sim.goal = { x, y }; }
  label(x: number, y: number, ru: string, en: string, size = 64, rot = -0.05) { this.labels.push({ x, y, ru, en, size, rot }); }
  hint(x: number, y: number, deg: number) { this.hints.push({ x, y, a: rad(deg) }); }

  isle(x: number, y: number, w: number, h: number, o: Isle = {}) {
    const s = this.next();
    const pts = outline(slab(w, h, s), o.round ?? Math.min(38, h * 0.4, w * 0.4), Math.min(6, h * 0.05), 26, s);
    return this.add(makeBody(pts, x, y, rad(o.rot), { biome: this.biome, seed: s, ...o }));
  }
  /** Straight-sided block: walls, ceilings, beams. */
  wall(x: number, y: number, w: number, h: number, o: Isle = {}) {
    const s = this.next();
    const pts = outline(box(w, h), o.round ?? Math.min(34, w * 0.4, h * 0.4), Math.min(6, w * 0.05), 26, s);
    return this.add(makeBody(pts, x, y, rad(o.rot), { biome: this.biome, seed: s, ...o }));
  }
  ball(x: number, y: number, r: number, o: Isle = {}) {
    const s = this.next();
    return this.add(makeBody(outline(ngon(r, 28), 20, Math.min(5, r * 0.04), 24, s), x, y, 0, { biome: this.biome, seed: s, ...o }));
  }
  /** Rotating cog with chunky teeth. */
  gear(x: number, y: number, r: number, teeth: number, spin: number, o: Isle = {}) {
    const p: number[] = [];
    for (let i = 0; i < teeth; i++)
      for (const [f, k] of [[-0.3, 0.76], [-0.18, 1], [0.18, 1], [0.3, 0.76]]) {
        const a = ((i + f) / teeth) * Math.PI * 2;
        p.push(dcos(a) * r * k, dsin(a) * r * k);
      }
    const s = this.next();
    return this.add(makeBody(outline(p, 14, 0, 22, s), x, y, 0, { biome: this.biome, seed: s, spin, ...o }));
  }
  crumble(x: number, y: number, w = 190, h = 62, o: Isle = {}) { return this.isle(x, y, w, h, { crumble: true, round: 24, ...o }); }
  barrel(x: number, y: number, deg = 0) {
    return this.add(makeBody(outline(box(150, 76), 16, 0, 18), x, y, rad(deg), { kind: 'barrel', biome: this.biome, seed: this.next() }));
  }
  rocket(x: number, y: number, deg = 0) {
    return this.add(makeBody(outline(box(158, 74), 24, 0, 18), x, y, rad(deg), { kind: 'rocket', biome: this.biome, seed: this.next() }));
  }
  /** Bouncy mushroom; (x, y) is the foot, deg = tilt from vertical. */
  mush(x: number, y: number, deg = 0) {
    const cap = [-84, -34, -58, -70, 0, -86, 58, -70, 84, -34, 60, -22, -60, -22];
    return this.add(makeBody(outline(cap, 14, 0, 20), x, y, rad(deg), { kind: 'mushroom', mat: BOUNCE, biome: this.biome, seed: this.next() }));
  }
  saw(x: number, y: number, r = 48, move?: Mv) {
    this.sim.hazards.push({ kind: 'saw', x, y, hx: x, hy: y, r, move: move && { dx: 0, dy: 0, ph: 0, ...move }, speed: 0, ph: 0, a: 0 });
  }
  crawler(body: Body, speed = 80, ph = 0) {
    this.sim.hazards.push({ kind: 'crawler', x: body.x, y: body.y, hx: 0, hy: 0, r: 20, body, speed, ph, a: 0 });
  }
  laser(x1: number, y1: number, x2: number, y2: number, T = 2.4, on = 0.5, ph = 0) { this.sim.lasers.push({ x1, y1, x2, y2, T, on, ph }); }

  private pick(kind: Pick['kind'], r: number, xy: number[]) {
    for (let i = 0; i < xy.length; i += 2) this.sim.picks.push({ kind, x: xy[i], y: xy[i + 1], r, off: false, tm: 0, id: this.sim.picks.length });
  }
  gem(...xy: number[]) { this.pick('gem', 22, xy); }
  orb(...xy: number[]) { this.pick('orb', 34, xy); }
  /** One of two powers above a resting place; taking one bursts the other. */
  power(x: number, y: number, power: number) { this.pick('power', 42, [x, y]); this.sim.picks[this.sim.picks.length - 1].power = power; }
  crystal(x: number, y: number) { this.pick('crystal', 44, [x, y]); }

  cannon(x: number, y: number, deg: number, sweep = 0, T = 3) {
    this.sim.cannons.push({ x, y, a0: rad(deg), a: rad(deg), sweep: rad(sweep), T, cd: 0 });
  }
  portal(x1: number, y1: number, x2: number, y2: number) {
    const i = this.sim.portals.length;
    this.sim.portals.push({ x: x1, y: y1, to: i + 1 }, { x: x2, y: y2, to: i });
  }
  planet(x: number, y: number, r: number, field = r * 2.5, g = 1250, o: Isle = {}) {
    this.sim.wells.push({ x, y, r: field, g });
    return this.ball(x, y, r, o);
  }
  wind(x: number, y: number, w: number, h: number, fx: number, fy: number) { this.sim.winds.push({ x, y, w, h, fx, fy }); }
}

export { ICE, SPIKE };
