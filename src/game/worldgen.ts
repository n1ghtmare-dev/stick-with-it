/** Procedural content: the shared open world and the endless climb. Same seed → same world for everyone. */
import { METRE } from '../net/protocol.ts';
import { TAU, clamp, hash2, noise2, rng } from '../core/math.ts';
import type { Rng } from '../core/math.ts';
import { Builder, ICE, SPIKE } from './builder.ts';
import { CLIMB_CHUNK, Plot } from './plot.ts';
import type { Sim } from './sim.ts';

export const CHUNK = 1560;
export const WORLD_SEED = 20261;
const CELL = CHUNK / 3;

/** Up is cosmos, east is jungle, south is factory, west is ice; canyon is home. */
export function biomeAt(cx: number, cy: number): number {
  const d = Math.hypot(cx, cy);
  if (d < 2.6) return 0;
  const a = Math.atan2(cy, cx) + (noise2(cx * 0.35, cy * 0.35, 5) - 0.5) * 1.3;
  const q = ((Math.round(a / (TAU / 4)) % 4) + 4) % 4;
  return [1, 3, 2, 4][q];
}
export const hasCrystal = (cx: number, cy: number) => (cx !== 0 || cy !== 0) && hash2(cx, cy, WORLD_SEED) % 5 === 0;
export const crystalPos = (cx: number, cy: number) => ({ x: cx * CHUNK, y: cy * CHUNK - 190 });

function dress(b: Builder, r: Rng, x: number, y: number, hard: number) {
  const k = r(), bio = b.biome;
  const w = 210 + r() * 170, h = 110 + r() * 150;
  if (k < 0.5) {
    const spiky = r() < hard * 0.7, side = (['b', 'l', 'r'] as const)[Math.floor(r() * 3)];
    const o = b.isle(x, y, w, h, { mat: bio === 2 && r() < 0.6 ? ICE : 0, rot: (r() - 0.5) * 16, patch: spiky ? [[side, 0.05, 0.95, SPIKE]] : [] });
    if (r() < 0.45) b.gem(x - 60, y - h / 2 - 70, x, y - h / 2 - 95, x + 60, y - h / 2 - 70);
    else if (bio === 1 && r() < 0.5) b.mush(x + (r() - 0.5) * 80, y - h / 2 + 8, (r() - 0.5) * 24);
    else if (r() < hard * 0.6) b.crawler(o, 60 + r() * 60, r());
  } else if (k < 0.62) b.ball(x, y, 70 + r() * 70, { mat: bio === 2 ? ICE : 0 });
  else if (k < 0.72) b.barrel(x, y, (r() - 0.5) * 50);
  else if (bio === 4 && k < 0.88) b.planet(x, y, 80 + r() * 40, 250);
  else if (bio === 3 && k < 0.86) b.gear(x, y, 120 + r() * 50, 8, (r() < 0.5 ? -1 : 1) * (0.5 + r() * 0.5));
  else if (bio === 1 && k < 0.86) b.wall(x, y, 300, 66, { swing: 0.7, swingT: 3 + r() * 2 });
  else if (k < 0.82) b.crumble(x, y, 180 + r() * 50);
  else if (k < 0.9) b.isle(x, y, 200, 80, { move: { dx: (r() - 0.5) * 260, dy: (r() - 0.5) * 260, T: 3.5 + r() * 2, ph: r() } });
  else if (k < 0.95) b.rocket(x, y, r() * 360);
  else { b.orb(x, y); b.gem(x + 90, y - 60); }
}

export function freeChunk(cx: number, cy: number, taken: Set<string>): Builder {
  const seed = hash2(cx, cy, WORLD_SEED + 1), r = rng(seed), b = new Builder(biomeAt(cx, cy), seed & 0xffffff);
  const ox = cx * CHUNK, oy = cy * CHUNK, hard = clamp(Math.hypot(cx, cy) / 9, 0, 1);
  const crystal = hasCrystal(cx, cy), home = cx === 0 && cy === 0;
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const x = ox + i * CELL, y = oy + j * CELL;
      if (!i && !j) {
        if (home) { b.isle(x, y + 60, 460, 260); b.label(x, y - 330, 'Свободный мир', 'Free World', 84); }
        else if (crystal) {
          const o = b.ball(x, y, 130);
          if (hard > 0.15) b.crawler(o, 100, r());
          if (hard > 0.5) b.crawler(o, 100, r());
          if (!taken.has(cx + ',' + cy)) { const p = crystalPos(cx, cy); b.crystal(p.x, p.y); }
        } else dress(b, r, x, y, hard);
        continue;
      }
      if (r() < 0.16) { if (r() < 0.6) b.orb(x + (r() - 0.5) * 120, y + (r() - 0.5) * 120); continue; }
      dress(b, r, x + (r() - 0.5) * 120, y + (r() - 0.5) * 120, home ? 0 : hard);
    }
  return b;
}

/** 30 world units are one metre of climb. */
export { METRE };
export { CLIMB_CHUNK };
export const climbBiome = (chunk: number) => Math.floor(chunk / 2.5) % 5;

/** Tower of the duels: a mix of everything that both phones can rewind. */
export function climbChunk(i: number, seed: number): Builder {
  const s = hash2(i, seed, 77), p = new Plot(i, climbBiome(i), s), { b, r } = p;
  const hard = clamp(i / 14, 0, 1), bio = b.biome, mat = bio === 2 ? ICE : 0;
  if (i === 0) { b.isle(0, 110, 520, 220); b.label(0, -330, 'Выше!', 'Climb!', 96); p.y = -240; }
  while (p.y > p.top + 100) {
    const side = p.side, x = side * (90 + r() * 230), k = r(), safe = 1 - hard, y = p.y;
    if (k < 0.34 + safe * 0.2) {
      const h = 90 + r() * 130, spiky = r() < (i ? 0.2 + hard * 0.5 : 0);
      const o = p.fit(y, (v) => b.isle(x, v, 190 + r() * 130, h, { mat: bio === 2 && r() < 0.5 ? ICE : 0, patch: spiky ? [[side > 0 ? 'r' : 'l', 0, 1, SPIKE], ['b', 0.1, 0.9, SPIKE]] : [] }));
      if (o && r() < hard * 0.45) b.crawler(o, 70 + hard * 60, r());
      if (o && bio === 1 && r() < 0.4) p.grow(b.mush(o.x, o.y - h / 2 + 8, -side * 8));
    } else if (k < 0.62) p.fit(y, (v) => b.crumble(x, v, 180));
    else if (k < 0.72) p.fit(y, (v) => b.wall(x, v, 80, 270, { mat }));
    else if (k < 0.82) p.fit(y, (v) => b.isle(x, v, 180, 76, { move: { dx: -side * (160 + r() * 160), T: 3.6 - hard } }));
    else if (k < 0.9) p.fit(y, (v) => (bio === 3 ? b.gear(x, v, 110, 7, side * 0.8) : b.wall(x, v, 250, 62, { spin: side * (0.7 + hard * 0.5) })));
    else p.fit(y, (v) => b.barrel(x, v, 0));
    if (r() < 0.5) p.gem(-x * 0.45, y - 120, -x * 0.65, y - 180);
    if (r() < 0.16) p.orb(-x * 0.7, y - 60);
    if (r() < hard * 0.32) p.saw(-x * 0.9, y - 40, 42, { dy: -140, T: 2.6 });
    if (bio === 3 && r() < hard * 0.4) p.laser(y - 150, 2.4, 0.4, 420);
    p.y -= 205 + r() * 95 + hard * 40;
    if (r() < 0.82) p.flip();
  }
  return p.done();
}

/** Streams chunks in and out of one live simulation. */
export class Streamer {
  private live = new Map<string, Builder>();
  sim: Sim;
  private make: (key: string) => Builder;
  onDrop: (b: Builder) => void = () => {};

  constructor(sim: Sim, make: (key: string) => Builder) { this.sim = sim; this.make = make; }

  get chunks() { return this.live.values(); }

  sync(keys: string[]) {
    const want = new Set(keys), s = this.sim;
    let changed = false;
    for (const [k, b] of this.live)
      if (!want.has(k) && !b.sim.bodies.includes(s.at!)) { this.live.delete(k); this.onDrop(b); changed = true; }
    for (const k of keys) if (!this.live.has(k)) { this.live.set(k, this.make(k)); changed = true; }
    if (!changed) return;
    for (const f of ['bodies', 'hazards', 'lasers', 'picks', 'wells', 'winds', 'cannons'] as const) {
      const all: unknown[] = [];
      for (const b of this.live.values()) all.push(...b.sim[f]);
      (s[f] as unknown[]) = all;
    }
  }
}
