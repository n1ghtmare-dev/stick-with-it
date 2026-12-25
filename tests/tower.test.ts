import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Climb } from '../src/game/climb.ts';
import { CLIMB_CHUNK } from '../src/game/plot.ts';
import { STEP, Sim, closest } from '../src/game/sim.ts';
import type { Body } from '../src/game/sim.ts';
import { Lava, POWERS, cruise, towerChunk, zoneAt } from '../src/game/tower.ts';
import { Streamer, climbChunk } from '../src/game/worldgen.ts';
import type { Builder } from '../src/game/builder.ts';

const tower = (make: (i: number) => Builder, n: number) => {
  const s = new Sim();
  new Streamer(s, (k) => make(+k)).sync(Array.from({ length: n }, (_, i) => String(i)));
  return s;
};
/** Points of the outline of `a` that lie inside `b`. */
const inside = (a: Body, b: Body) => {
  if (Math.hypot(a.x - b.x, a.y - b.y) > a.br + b.br) return false;
  for (let k = 0; k < a.n; k += 2) if (closest(b, a.x + a.pts[k * 2] * a.ca - a.pts[k * 2 + 1] * a.sa, a.y + a.pts[k * 2] * a.sa + a.pts[k * 2 + 1] * a.ca) < -4) return true;
  return false;
};

for (const [name, make] of [['climb', towerChunk], ['duel', climbChunk]] as const)
  test(`${name}: saws, lasers and blocks never run into each other`, () => {
    for (let seed = 1; seed <= 6; seed++) {
      const s = tower((i) => make(i, seed), 16);
      for (const p of s.picks) if (p.kind !== 'power') for (const b of s.bodies) if (!b.spin && !b.swing && !b.move) assert.ok(closest(b, p.x, p.y) > 0, `${p.kind} in a block, seed ${seed}`);
      for (let t = 0; t < 40; t++) {
        for (let i = 0; i < 24; i++) s.stepWorld(STEP);
        for (const h of s.hazards) if (h.kind === 'saw') for (const b of s.bodies) assert.ok(closest(b, h.x, h.y) > h.r, `saw in a block, seed ${seed}, ${Math.round(h.x)} ${Math.round(h.y)}`);
        s.bodies.forEach((a, i) => { if (a.kind !== 'mushroom') for (let j = 0; j < i; j++) if (s.bodies[j].kind !== 'mushroom') assert.ok(!inside(a, s.bodies[j]), `blocks overlap, seed ${seed}, ${Math.round(a.x)} ${Math.round(a.y)}`); });
        for (const l of s.lasers) for (const b of s.bodies) for (let u = 0; u <= 1; u += 0.04) assert.ok(closest(b, l.x1 + (l.x2 - l.x1) * u, l.y1) > 0, `laser through a block, seed ${seed}`);
      }
    }
  });

test('zones come in a new order and do not repeat side by side', () => {
  const line = (seed: number) => Array.from({ length: 30 }, (_, k) => zoneAt(k * 100 + 1, seed).ru);
  assert.deepEqual(line(5), line(5));
  assert.notDeepEqual(line(5), line(6));
  for (let seed = 1; seed < 200; seed++) for (const rules of [1, 2]) Array.from({ length: 30 }, (_, k) => zoneAt(k * 100 + 1, seed, rules).ru).forEach((z, i, a) => assert.ok(!i || a[i - 1] !== z, `seed ${seed}: ${z} twice`));
  assert.ok(new Set(line(5)).size >= 11);
});

test('a look does not come back soon and no kind of zone is left out', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const looks = Array.from({ length: 34 }, (_, k) => towerChunk(k * 2, seed).biome), names = Array.from({ length: 34 }, (_, k) => zoneAt(k * 100 + 1, seed).ru);
    assert.equal(new Set(looks.slice(0, 5)).size, 5, `seed ${seed}: ${looks.slice(0, 5)}`);
    looks.forEach((b, i) => assert.ok(!looks.slice(Math.max(0, i - 3), i).includes(b), `seed ${seed}: look ${b} again at ${i}`));
    names.forEach((z, i) => assert.ok(z === 'Золото!' || !names.slice(Math.max(0, i - 7), i).includes(z), `seed ${seed}: ${z} again at ${i}`));
    assert.ok(new Set(names).size >= 11, `seed ${seed}: ${new Set(names).size} kinds`);
  }
});

test('one resting place in six has a shield, never two of them close together', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const at = Array.from({ length: 30 }, (_, k) => k + 1).filter((k) => towerChunk(k * 2, seed).sim.picks.some((p) => p.kind === 'power' && POWERS[p.power!].id === 'shield'));
    assert.equal(at.length, 5, `seed ${seed}: ${at}`);
    at.forEach((k, i) => assert.ok(!i || k - at[i - 1] > 2, `seed ${seed}: ${at}`));
  }
});

test('the daily route changes its rules overnight', () => {
  assert.deepEqual([0, 20812, 20813].map((day) => new Climb(day, 5).rules), [2, 1, 2]);
});

test('every resting place offers two different powers and taking one bursts the other', () => {
  for (let i = 2; i < 30; i += 2) {
    const s = towerChunk(i, 77).sim, [a, b] = s.picks.filter((p) => p.kind === 'power');
    assert.ok(a && b && a.power !== b.power && POWERS[a.power!] && POWERS[b.power!]);
    s.spawn(a.x, a.y); s.step();
    assert.ok(a.off && b.off);
    assert.equal(s.events.find((e) => e.type === 'power')?.id, a.power);
  }
});

test('a shield takes one hit, a boost flies through blocks', () => {
  const s = new Sim(); s.shield = 1; s.air = 1; s.spawn(0, 0);
  s.hazards.push({ kind: 'saw', x: 10, y: 0, hx: 10, hy: 0, r: 40, speed: 0, ph: 0, a: 0 });
  s.step();
  assert.ok(!s.dead && s.shield === 0 && s.guard > 0 && s.charge === 2);
  s.spawn(0, 0); s.guard = 0; s.step();
  assert.ok(s.dead);
  const w = tower((i) => towerChunk(i, 3), 3); w.spawn(0, -400); w.boost = 1.25;
  for (let t = 0; t < 1.25; t += STEP) w.step();
  assert.ok(!w.dead && w.y < -2000);
});

test('the lava never outruns a player for good, erupts, rests and freezes', () => {
  assert.ok(cruise(500) < 150 && cruise(1000) < 170 && cruise(3000) > cruise(1000));
  const l = new Lava(); let told = 0;
  // A calm climber, 6 m/s, stays ahead for a kilometre.
  for (let t = 0; t < 1000 / 6; t += STEP) { if (l.step(STEP, -t * 180, t * 6, false)) told++; assert.ok(l.y > -t * 180, `caught at ${Math.round(t * 6)} m`); }
  assert.ok(told >= 4);
  l.frozen = 2; const y = l.y; l.step(STEP, y - 500, 1000, false); assert.equal(l.y, y);
  l.rest(y - 500); assert.equal(l.y, y + 400);
});

test('no idle power is offered: a third shield, or double drops on their own day', () => {
  const pairs = (c: Climb) => { const m = new Map<number, number[]>(); for (const p of c.sim.picks) if (p.kind === 'power' && !p.off) m.set(p.y, [...(m.get(p.y) ?? []), p.power!]); return [...m.values()]; };
  const ids = (c: Climb) => pairs(c).flat().map((k) => POWERS[k].id), seen = new Set<string>();
  let old = 0, one = 0;
  for (let seed = 1; seed <= 40; seed++) for (const day of [0, 1]) {
    for (const [rules, shields] of [[2, 2], [2, 1], [1, 2], [1, 1], [0, 2]] as const) {
      const c = new Climb(day, seed, undefined, undefined, rules), s = c.sim;
      s.shield = shields;
      for (const chunk of [2, 6, 10]) {
        // Carried up to the resting place; the lava has not started yet.
        s.at = null; s.x = 500; s.y = s.oy = -chunk * CLIMB_CHUNK - 40; s.vx = s.vy = 0; s.shield = shields; c.step(); s.events.length = 0;
        const got = pairs(c), all = ids(c);
        assert.ok(got.length > 0);
        if (!rules) { old += +all.includes('shield'); continue; }
        for (const [a, b] of got) assert.ok(b !== undefined && a !== b, `two different powers, seed ${seed}`);
        if (shields === 2) { assert.ok(!all.includes('shield'), `shield, seed ${seed}`); all.forEach((q) => seen.add(q)); } else one += +all.includes('shield');
        if (day === 1) assert.ok(!all.includes('double'), `double, seed ${seed}`);
      }
    }
  }
  // Shields are still there for those who can use them, every other power takes its turn, old runs keep the old rule.
  assert.ok(one > 20 && old > 20, `${one} ${old}`);
  assert.deepEqual([...seen].sort(), ['boost', 'double', 'freeze', 'magnet', 'wings']);
});
