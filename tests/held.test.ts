import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Board } from '../server/board.ts';
import { Store } from '../server/store.ts';
import { Tapes } from '../server/tapes.ts';
import { rng } from '../src/core/math.ts';
import { Climb, dailySeed } from '../src/game/climb.ts';
import { climbOf, pack, rewind, shoot, toShot, unpack } from '../src/game/tape.ts';
import type { Shot } from '../src/game/tape.ts';

const disk: Record<string, string> = {};
Object.assign(globalThis, { location: new URL('http://x/'), window: { setTimeout: () => 0 }, sessionStorage: { clear() {} } });
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => disk[k] ?? null, setItem: (k: string, v: string) => { disk[k] = v; }, removeItem: (k: string) => { delete disk[k]; } } });
const S = await import('../src/game/store.ts');

/** Plays carelessly; `cut` interrupts the run at that step, packs it and goes on in a new world. */
function play(day: number, seed: number, dice: number, cut = -1, after = false, rules = 2) {
  let c = new Climb(day, seed, undefined, undefined, rules), shots: Shot[] = [], wait = 40, tick = 0;
  const r = rng(dice), swap = () => {
    const q = unpack(pack({ kind: 'c', n: day, seed, end: tick, shots, rules }), true)!;
    c = climbOf(q); rewind(q, c); shots = q.shots;
  };
  for (; !c.sim.dead && tick < 120 * 60; tick++) {
    if (tick === cut && !after) swap();
    if (--wait <= 0) {
      const s = c.sim, q = toShot(r() - 0.5 - s.x / 900, -0.4 - r(), 0.55 + r() * 0.45, tick);
      if (shoot(s, q)) shots.push(q);
      s.events.length = 0;
      wait = s.at || s.cannon ? 30 + r() * 90 : 20 + r() * 30;
    }
    if (tick === cut && after) swap();
    c.step(); c.sim.events.length = 0;
  }
  return { c, tick, shots, end: [c.metres, c.sim.gems, c.sim.launches, tick, c.sim.x, c.sim.y, c.lava.y, JSON.stringify(c.powers())], tape: pack({ kind: 'c', n: day, seed, end: tick, shots, rules }) };
}

test('an interrupted climb goes on as if nothing had happened', () => {
  let cuts = 0;
  for (let k = 0; k < 16; k++) {
    // Runs left before the rule about idle powers go on without it.
    const rules = 2 - (k % 3), day = k % 2 ? 20810 + k : 0, seed = day ? dailySeed(day) : k * 977 + 5, whole = play(day, seed, k, -1, false, rules);
    // In the middle, in flight, and in the very step of a launch: before the world has moved.
    const at = [1, whole.tick >> 1, whole.tick - 2, ...whole.shots.slice(0, 6).map((q) => q.t)];
    for (const cut of at) for (const after of [false, true]) { assert.deepEqual(play(day, seed, k, cut, after, rules).end, whole.end, `run ${k}, step ${cut}, ${after}`); cuts++; }
  }
  assert.ok(cuts > 200, String(cuts));
});

test('a kept run may be longer than a tape for others', () => {
  const s = pack({ kind: 'c', n: 0, seed: 5, end: 2 * 3600 * 120, shots: Array.from({ length: 6000 }, (_, i) => ({ t: i * 140, a: i, p: 200 })) });
  assert.equal(unpack(s), null);
  assert.equal(unpack(s, true)?.shots.length, 6000);
  assert.equal(unpack(s.replace(/^\d+/, '999'), true), null, 'a tower of another version is still refused');
});

test('two climbs wait side by side, and broken ones are forgotten', () => {
  const a = { t: 'x', m: 340, gems: 60, day: 0 }, b = { t: 'y', m: 20, gems: 1, day: 20810, over: true };
  S.holdRun(false, a); S.holdRun(true, b);
  assert.deepEqual([S.heldRun(false), S.heldRun(true)], [a, b]);
  S.holdRun(false, null);
  assert.deepEqual([S.heldRun(false), S.heldRun(true)], [null, b]);
  for (const bad of ['', 'x', 'null', '5', '{"d":5}', '{"d":{"t":5,"m":1,"gems":1,"day":0}}', '{"d":{"t":"x","m":-1,"gems":1,"day":0}}', '{"d":{"t":"x","m":1.5,"gems":1,"day":0}}']) { disk['stick-runs'] = bad; assert.equal(S.heldRun(true), null, bad); }
  S.holdRun(true, b);
  assert.deepEqual(S.heldRun(true), b, 'a broken shelf is replaced');
  S.wipe();
  assert.equal(disk['stick-runs'], undefined);
  S.holdRun(true, b);
  assert.equal(disk['stick-runs'], undefined, 'nothing is written after the player has erased everything');
});

test('the server gives a resumed run its height, but only for a real tape', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'held-')), store = new Store(join(dir, 'db.json')), day = 20810, T = day * 86400000 + 3600000;
  store.flush = () => {}; store.touch('1', 'Аня', 'ru');
  const board = new Board(store, new Tapes(join(dir, 'tapes'))), now = () => T;
  const { c, tape } = Array.from({ length: 60 }, (_, i) => play(day, dailySeed(day), i + 1)).sort((a, b) => b.c.metres - a.c.metres)[0], m = c.metres;
  assert.ok(m > 20, String(m));
  // 60 m are free for everybody, the rest has to come from the tape or from the clock.
  assert.equal(board.submit('1', await board.reopen('1', day, tape, now), m + 61, T), false);
  assert.equal(board.submit('1', await board.reopen('1', day, tape, now), m + 60, T), true);
  for (const bad of ['', 'x', tape.replace(/^\d+/, '999')]) assert.equal(board.submit('1', await board.reopen('1', day, bad, now), 61, T), false);
  assert.equal(board.submit('1', await board.reopen('1', 0, tape, now), 61, T), false, 'a tape of the daily route says nothing about a free climb');
  assert.equal(await board.reopen('1', day + 5, tape, now), '');
  await board.done;
});
