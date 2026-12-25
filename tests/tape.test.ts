import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Board } from '../server/board.ts';
import { Store } from '../server/store.ts';
import { Tapes } from '../server/tapes.ts';
import { rng } from '../src/core/math.ts';
import { Climb, dailySeed } from '../src/game/climb.ts';
import { HINTS } from './hints.ts';
import { LEVELS } from '../src/game/levels.ts';
import { PARS } from '../src/game/pars.ts';
import { judge, openLevel, pack, shoot, toShot, unpack } from '../src/game/tape.ts';
import type { Shot } from '../src/game/tape.ts';
import { towerChunk } from '../src/game/tower.ts';

/** A lively player who jumps around without much thought: enough to touch platforms, powers, orbs and lava. */
function play(day: number, seed: number, dice: number, rules?: number) {
  const c = new Climb(day, seed, undefined, undefined, rules), s = c.sim, r = rng(dice), shots: Shot[] = [];
  let wait = 40;
  for (; !s.dead && c.tick < 120 * 90; c.step(), s.events.length = 0) {
    if (--wait > 0) continue;
    const q = toShot(r() - 0.5 - s.x / 900, -0.4 - r(), 0.55 + r() * 0.45, c.tick);
    if (shoot(s, q)) shots.push(q);
    wait = s.at || s.cannon ? 30 + r() * 90 : 20 + r() * 30;
  }
  return { c, tape: pack({ kind: 'c', n: day, seed, end: c.tick, shots, rules: c.rules }) };
}
/** The best of many careless runs. */
const good = (day: number, seed: number, n = 60) => Array.from({ length: n }, (_, i) => play(day, seed, i + 1)).sort((a, b) => b.c.metres - a.c.metres)[0];

test('a played back climb ends exactly like the real one', async () => {
  let shots = 0, high = 0;
  for (let k = 0; k < 40; k++) {
    const day = k % 2 ? 20810 + (k >> 1) : 0, { c, tape } = play(day, day ? dailySeed(day) : k * 977 + 5, k), q = unpack(tape)!, got = await judge(q);
    assert.deepEqual([got.metres, got.launches, got.gems, got.ticks], [c.metres, c.sim.launches, c.sim.gems, c.tick], `run ${k}`);
    shots += q.shots.length; high = Math.max(high, got.metres);
  }
  assert.ok(shots > 300 && high > 60, `${shots} launches, ${high} m`);
});

test('tapes survive packing; broken and foreign ones are refused', () => {
  const q = { kind: 'c' as const, rules: 0, n: 20810, seed: 987654321, end: 100000, shots: [{ t: 0, a: 0, p: 0 }, { t: 127, a: 65535, p: 255 }, { t: 128, a: 1, p: 7 }, { t: 90000, a: 40000, p: 128 }] };
  for (let n = 0; n <= 4; n++) assert.deepEqual(unpack(pack({ ...q, shots: q.shots.slice(0, n) })), { ...q, shots: q.shots.slice(0, n) });
  for (const rules of [0, 1, 2]) assert.deepEqual(unpack(pack({ ...q, rules })), { ...q, rules });
  const s = pack(q);
  for (const bad of [null, 5, '', 'x', s.replace(/^\d+/, '999'), s.slice(0, -2), s + '!', s.replace('.c.', '.l.'), pack({ ...q, end: 50 }), s + 'A'.repeat(30000)]) assert.equal(unpack(bad), null, String(bad).slice(0, 40));
});

test('known passages still finish every level', async () => {
  assert.equal(HINTS.length, LEVELS.length);
  for (const [i, h] of HINTS.entries()) {
    const q = unpack(h);
    assert.ok(q?.kind === 'l' && q.n === i, `level ${i + 1}`);
    const got = await judge(q);
    // Red here means that levels or physics have changed: raise TAPE in tape.ts and run `npm run solve -- --hints`.
    assert.ok(got.won, `level ${i + 1} is not finished by its known passage`);
    assert.ok(got.launches <= PARS[i] + 3, `level ${i + 1}: ${got.launches}`);
  }
});

const GOLDEN_1 = ['24/833/346','42/774/-400','14/275/413','86/857/-225','922829949'];
const GOLDEN_2 = ['24/833/346', '42/774/-400', '14/275/413', '86/857/-225', '-1044224376'];
for (const [rules, golden] of [[1, GOLDEN_1], [2, GOLDEN_2]] as const) test(`the tower is the one the kept tapes were made in, rules ${rules}`, async () => {
  // Red here means that the tower or the physics have changed. Tower: a new number in RULES. Physics: raise TAPE in tape.ts, then put the new numbers.
  const sum = [1, 2, 3, 4].map((k) => play(k % 2 ? 0 : 20810 + k, k * 31, k, rules).c).map((c) => `${c.metres}/${c.tick}/${Math.round(c.sim.x)}`);
  let print = 0;
  for (let i = 0; i < 40; i++) { const { sim: s } = towerChunk(i, 12345, rules); for (const v of [...s.bodies.flatMap((b) => [b.x, b.y, b.a, b.n]), ...s.hazards.flatMap((h) => [h.hx, h.hy, h.r]), ...s.picks.flatMap((p) => [p.x, p.y]), ...s.cannons.map((c) => c.a0)]) print = (Math.imul(print, 31) + Math.round(v * 100)) | 0; }
  assert.deepEqual([...sum, String(print)], golden);
});

test('a level restarted by hand plays back the same as a fresh one', async () => {
  const q = unpack(HINTS[18])!, s = openLevel(18).sim, start = s.save();
  for (let i = 0; i < 400; i++) s.step();
  s.load(start); s.launches = 0; s.gems = 0; s.events.length = 0;
  let t = 0, i = 0;
  for (; !s.won && !s.dead && t < q.end + 5; t++) { while (q.shots[i]?.t === t) shoot(s, q.shots[i++]); s.step(); }
  const got = await judge(q);
  assert.deepEqual([s.won, t, s.launches], [true, got.ticks, got.launches]);
});

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'tapes-')), store = new Store(join(dir, 'db.json')), tapes = new Tapes(join(dir, 'tapes'));
  store.flush = () => {};
  ['Аня', 'Боря'].forEach((n, i) => store.touch(String(i + 1), n, 'ru'));
  return { dir, store, tapes, board: new Board(store, tapes) };
}

test('records come with a tape that is checked, replaced and forgotten', async () => {
  const { dir, store, tapes, board } = setup(), day = 20810, T = day * 86400000 + 3600000, key = store.keyOf('1');
  const a = good(day, dailySeed(day)), m = a.c.metres;
  const send = async (user: string, metres: number, tape: string, at = T) => { const ok = board.submit(user, board.open(user, day, at), metres, at + 600_000, tape); await board.done; return ok; };
  assert.ok(await send('1', m, a.tape));
  assert.ok(tapes.has(key, 'c') && tapes.has(key, 'd' + day));
  assert.equal(await tapes.read(key, 'c'), a.tape);
  assert.deepEqual([board.view('day', day, '1', false).top[0].tp, board.view('climb', day, '1', false).top[0].tp], [true, true]);
  // Somebody else's claim with a tape of a lower run counts as before, but there is nothing to watch.
  assert.ok(await send('2', m + 50, a.tape));
  assert.equal(board.view('day', day, '1', false).top[0].tp, undefined);
  // A weaker run leaves the tape alone, a better one without a tape removes it.
  assert.ok(await send('1', m - 1, '')); assert.ok(tapes.has(key, 'c'));
  assert.ok(await send('1', m + 1, 'junk')); assert.ok(!tapes.has(key, 'c'));
  // A new server finds the files.
  await tapes.write(key, 'c', a.tape);
  assert.ok(new Tapes(join(dir, 'tapes')).has(key, 'c'));
  tapes.forget(key);
  assert.deepEqual(readdirSync(join(dir, 'tapes')), []);
});

test('levels: the server plays the tape itself and keeps the best passage', async () => {
  const { store, tapes, board } = setup(), h = HINTS[2], q = unpack(h)!;
  assert.equal(await board.pass('1', pack({ ...q, shots: q.shots.slice(0, 1) })), null);
  assert.equal(await board.pass('1', HINTS[2].replace('.2.', '.3.')), null);
  // The same way with a long look around first takes more time.
  const slow = pack({ ...q, end: q.end + 240, shots: q.shots.map((s) => ({ ...s, t: s.t + 240 })) });
  assert.equal(await board.pass('1', slow), 2);
  const was = board.passes(2, '1').me!.t;
  assert.equal(await board.pass('1', h), 2); assert.equal(await board.pass('2', h), 2);
  assert.equal(board.passes(2, '1').me!.t, Math.round((was - 2) * 10) / 10);
  assert.equal(await board.pass('1', slow), 2); assert.equal(await tapes.read(store.keyOf('1'), 'l2'), h);
  const v = board.passes(2, '2');
  assert.deepEqual([v.total, v.top[0].name, v.me?.n, v.me?.v, v.me?.tp], [2, 'Аня', 2, q.shots.length, true]);
  assert.equal(await tapes.read(store.keyOf('1'), 'l2'), h);
  assert.equal(board.passes(3, '1').total, 0);
});

test('runs from before the rule about idle powers play back as they were', async () => {
  // Picked runs that take a power the new rule would have swapped, on days of double drops.
  for (const [day, k] of [[20109, 747], [20045, 1211], [20137, 394]]) {
    const ends = [0, 1].map((rules) => {
      const c = new Climb(day, dailySeed(day), undefined, undefined, rules), s = c.sim, r = rng(k), shots: Shot[] = [];
      let wait = 40;
      for (; !s.dead && c.tick < 120 * 60; c.step(), s.events.length = 0) { if (--wait > 0) continue; const q = toShot(r() - 0.5 - s.x / 900, -0.4 - r(), 0.55 + r() * 0.45, c.tick); if (shoot(s, q)) shots.push(q); wait = 25 + r() * 70; }
      return { c, tape: unpack(pack({ kind: 'c', n: day, seed: c.seed, end: c.tick, shots, rules }))! };
    });
    for (const { c, tape } of ends) { const got = await judge(tape); assert.deepEqual([got.metres, got.ticks], [c.metres, c.tick], `run ${k}`); }
    assert.notEqual(ends[0].c.metres, ends[1].c.metres, 'the rule matters in this run');
  }
});
