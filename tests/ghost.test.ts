import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rng } from '../src/core/math.ts';
import { Climb, dailySeed } from '../src/game/climb.ts';
import { Ghost, LEAD, headStart } from '../src/game/ghost.ts';
import { judge, pack, shoot, toShot, unpack } from '../src/game/tape.ts';
import type { Shot, Tape } from '../src/game/tape.ts';

/** A lively careless player, as in tape.test.ts. Starts at the step the climb is at; `each` runs after every step, `see` gets the state. */
function play(c: Climb, dice: number, look = 40, each = () => {}, see = (_: string) => {}): Tape {
  const s = c.sim, r = rng(dice), shots: Shot[] = [], till = c.tick + 120 * 60;
  for (let wait = look; !s.dead && c.tick < till; each()) {
    if (--wait <= 0) {
      const q = toShot(r() - 0.5 - s.x / 900, -0.4 - r(), 0.55 + r() * 0.45, c.tick);
      if (shoot(s, q)) shots.push(q);
      wait = s.at || s.cannon ? 30 + r() * 90 : 20 + r() * 30;
    }
    c.step(); s.events.length = 0;
    see(state(c));
  }
  return unpack(pack({ kind: 'c', n: c.day, seed: c.seed, end: c.tick, shots, rules: c.rules }))!;
}
const state = ({ sim: s, lava, metres, tick }: Climb) => [tick, metres, s.x, s.y, s.vx, s.vy, s.gems, s.launches, s.shield, lava.y, lava.frozen, s.bodies.length, ...s.bodies.map((b) => b.x + b.y + b.a + +b.off)].join();
/** Every kind of day and free climbs. */
const towers = Array.from({ length: 16 }, (_, k): [number, number] => { const day = k % 2 ? 20810 + (k >> 1) : 0; return [day, day ? dailySeed(day) : k * 977 + 5]; });

test('a ghost ends where the judge says the run ends', async () => {
  for (const [k, [day, seed]] of towers.entries()) {
    const c = new Climb(day, seed), q = play(c, k + 1), g = new Ghost(q), got = await judge(q);
    while (!g.done) g.step();
    const s = g.climb.sim;
    assert.deepEqual([g.climb.metres, g.tick, s.launches, s.gems], [got.metres, got.ticks, got.launches, got.gems], `run ${k}`);
    assert.deepEqual([g.climb.metres, g.tick, s.x, s.y, s.events.length], [c.metres, c.tick, c.sim.x, c.sim.y, 0], `run ${k}`);
  }
});

test('a ghost changes nothing for the player, and the own tape stays true', async () => {
  let shots = 0;
  for (const [k, [day, seed]] of towers.entries()) {
    // The friend looks around for up to ten seconds first.
    const look = 100 + k * 75, q = play(new Climb(day, seed), k + 1, look), runs = [true, false].map((on) => {
      const c = new Climb(day, seed), g = on ? new Ghost(q) : null, seen: string[] = [], n = headStart(q, c, g);
      assert.deepEqual([n, c.tick, g?.tick ?? n], [Math.max(0, q.shots[0].t - LEAD), n, n]);
      const own = play(c, k + 50, 30, () => g?.step(), (s) => seen.push(s));
      if (g && !g.done) assert.equal(g.tick, c.tick);
      return { c, own, seen };
    });
    assert.deepEqual(runs[0].seen, runs[1].seen, `run ${k}`);
    assert.deepEqual(runs[0].own, runs[1].own);
    const { c, own } = runs[0], got = await judge(own);
    assert.deepEqual([got.metres, got.ticks, got.gems], [c.metres, c.tick, c.sim.gems], `run ${k}`);
    shots += own.shots.length;
  }
  assert.ok(shots > 60, `${shots} launches`);
});

test('a ghost that is done stays put; a tape without an end in the lava just stops', () => {
  const q = play(new Climb(0, 5), 1), whole = new Ghost(q), cut = new Ghost({ ...q, end: q.shots[0].t + 20, shots: q.shots.slice(0, 1) });
  for (const g of [whole, cut]) {
    while (!g.done) g.step();
    const was = [g.tick, state(g.climb)];
    for (let i = 0; i < 500; i++) g.step();
    assert.deepEqual([g.tick, state(g.climb)], was);
  }
  assert.ok(whole.climb.sim.dead && !cut.climb.sim.dead);
  assert.equal(cut.tick, q.shots[0].t + 23);
  assert.equal(headStart({ ...q, shots: [] }, new Climb(0, 5), null), 0);
});

test('saves from before challenges show the ghost; the choice survives loading and merging', async () => {
  // The store asks the page where it lives as soon as it is loaded.
  Object.assign(globalThis, { location: { hash: '', search: '' } });
  const { merge, parse } = await import('../src/game/store.ts');
  const old = parse('{"v":1,"ts":5,"drops":7,"set":{"snd":false,"mus":true,"vib":true,"inv":true,"lang":"ru"}}')!, off = parse('{"v":1,"ts":9,"set":{"ghost":false}}')!;
  assert.deepEqual(old.set, { snd: false, mus: true, vib: true, inv: true, ghost: true, lang: 'ru' });
  assert.equal(parse('{"v":1}')!.set.ghost, true);
  assert.deepEqual([off.set.ghost, off.set.snd, merge(old, off).set.ghost, merge(off, old).set.ghost, merge(off, old).drops], [false, true, false, false, 0]);
  assert.equal(parse('{"v":2}'), null);
});
