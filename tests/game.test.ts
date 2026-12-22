import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEVELS, buildLevel } from '../src/game/levels.ts';
import { PARS } from '../src/game/pars.ts';
import { R, STEP, closest } from '../src/game/sim.ts';
import type { Sim } from '../src/game/sim.ts';
import { climbChunk, crystalPos, freeChunk, hasCrystal } from '../src/game/worldgen.ts';

const run = (s: Sim, sec: number) => { for (let t = 0; t < sec; t += STEP) s.step(); };

test('every level has a goal, three gems, a par and a safe spawn', () => {
  assert.equal(PARS.length, LEVELS.length);
  LEVELS.forEach((l, i) => {
    const s = buildLevel(i).sim;
    assert.ok(s.goal, l.en);
    assert.ok(PARS[i] > 0, l.en);
    assert.equal(s.picks.filter((p) => p.kind === 'gem').length, 3, l.en);
    run(s, 1.5);
    assert.ok(s.at && !s.dead, `${l.en}: the blob must land on something`);
  });
});

test('simulation is deterministic', () => {
  const play = () => { const s = buildLevel(4).sim; run(s, 1); s.launch(0.3, -0.95, 1); run(s, 3); return [s.x, s.y, s.vx, s.vy]; };
  assert.deepEqual(play(), play());
});

test('save/load restores the exact future', () => {
  const s = buildLevel(5).sim;
  run(s, 1);
  const snap = s.save(), go = () => { s.launch(0.5, -0.86, 0.72); run(s, 1.2); return [s.x, s.y, s.t]; };
  const a = go();
  s.load(snap);
  assert.deepEqual(go(), a);
});

test('the blob never sinks into terrain', () => {
  const s = buildLevel(1).sim;
  for (let i = 0; i < 60; i++) {
    run(s, 0.4);
    if (s.dead) break;
    for (const b of s.bodies) assert.ok(closest(b, s.x, s.y) > R - 1.5);
    s.launch(Math.cos(i * 2.4), Math.sin(i * 2.4), 1);
  }
});

test('procedural worlds are identical for everyone', () => {
  const sig = (b: ReturnType<typeof freeChunk>) => b.sim.bodies.map((o) => [o.kind, o.hx, o.hy, o.n]);
  assert.deepEqual(sig(freeChunk(4, -3, new Set())), sig(freeChunk(4, -3, new Set())));
  assert.deepEqual(sig(climbChunk(3, 42)), sig(climbChunk(3, 42)));
});

test('a collected crystal does not come back', () => {
  let cx = 1;
  while (!hasCrystal(cx, 0)) cx++;
  const has = (t: Set<string>) => freeChunk(cx, 0, t).sim.picks.some((p) => p.kind === 'crystal' && p.x === crystalPos(cx, 0).x);
  assert.ok(has(new Set()));
  assert.ok(!has(new Set([`${cx},0`])));
});

test('saves from two devices are merged without losing progress', async () => {
  Object.assign(globalThis, { location: { hash: '', search: '' } });
  const { merge, save } = await import('../src/game/store.ts');
  const a = { ...structuredClone(save), ts: 2, drops: 5, lv: [[1, 4, 900]] as [number, number, number][], climb: 10 };
  const b = { ...structuredClone(save), ts: 1, drops: 99, lv: [[2, 3, 1200], [1, 5, 700]] as [number, number, number][], climb: 40 };
  const m = merge(a, b);
  assert.deepEqual(m.lv, [[3, 3, 900], [1, 5, 700]]);
  assert.equal(m.climb, 40);
  assert.equal(m.drops, 5);
});
