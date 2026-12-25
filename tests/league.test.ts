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
import { LEAGUE, WARES, keyOf } from '../src/game/goods.ts';
import { pack, shoot, toShot } from '../src/game/tape.ts';
import type { Shot } from '../src/game/tape.ts';
import { closeOf, weekOf } from '../src/net/league.ts';

const DAY = 86400_000, MON = 20808, W = weekOf(MON), GRACE = 10 * 60_000;
const noon = (day: number) => day * DAY + DAY / 2;
function setup(tapes: (dir: string) => Tapes | null = () => null) {
  const dir = mkdtempSync(join(tmpdir(), 'league-')), store = new Store(join(dir, 'db.json'));
  ['Аня', 'Боря', 'Вика', 'Гена'].forEach((n, i) => store.touch(String(i + 1), n, 'ru'));
  const board = new Board(store, tapes(join(dir, 'tapes')));
  return { dir, store, board, league: board.league, sums: (now = noon(MON + 1)) => board.view('week', Math.floor(now / DAY), '1', false, now).top.map((r) => [r.name, r.v, r.days]) };
}

test('a week runs from Monday to Sunday and closes on Monday at noon in Moscow', () => {
  assert.equal(new Date(MON * DAY).getUTCDay(), 1);
  for (let d = 0; d < 7; d++) assert.equal(weekOf(MON + d), W);
  assert.deepEqual([weekOf(MON - 1), weekOf(MON + 7)], [W - 1, W + 1]);
  assert.equal(new Date(closeOf(W)).toISOString(), new Date((MON + 7) * DAY + 9 * 3600_000).toISOString());
});

test('the best run of every day counts, the days add up, ties go to the first', () => {
  const { league, sums, board, store } = setup();
  league.add('1', MON, 100, noon(MON)); league.add('1', MON, 80, noon(MON)); league.add('1', MON, 120, noon(MON)); league.add('1', MON + 1, 50, noon(MON + 1));
  league.add('2', MON + 1, 170, noon(MON + 1) - 5); league.add('3', MON - 1, 900, noon(MON - 1));
  assert.deepEqual(sums(), [['Боря', 170, 1], ['Аня', 170, 2]]);
  store.befriend('1', '3');
  const v = board.view('week', MON + 1, '1', true, noon(MON + 1));
  assert.deepEqual([v.total, v.me?.n, v.league?.week, v.league?.ends, v.league?.wait], [1, 1, W, closeOf(W), true]);
});

test('prizes are handed out once, to three places, only after the end', () => {
  const { league, store, board } = setup();
  [[1, 100], [2, 400], [3, 300], [4, 200]].forEach(([id, m]) => league.add(String(id), MON + 2, m, noon(MON + 2)));
  league.settle(closeOf(W) + GRACE - 1);
  assert.equal(store.data.users['2'].won, undefined);
  for (let i = 0; i < 3; i++) league.settle(closeOf(W) + GRACE);
  assert.deepEqual(['1', '2', '3', '4'].map((id) => store.data.users[id].won), [undefined, [{ w: W, n: 1, v: 400 }], [{ w: W, n: 2, v: 300 }], [{ w: W, n: 3, v: 200 }]]);
  const now = closeOf(W) + DAY, v = board.view('week', MON + 8, '3', false, now);
  assert.deepEqual([v.total, v.league!.past.map((p) => p.name), v.league!.won, v.league!.wait], [0, ['Боря', 'Вика', 'Гена'], [{ w: W, n: 2, v: 300 }], undefined]);
  // Neither a late run nor a late check brings the closed week back.
  league.add('1', MON + 6, 999, closeOf(W) + 1); league.add('1', MON + 6, 999, closeOf(W) - 1);
  assert.deepEqual(store.data.league, {});
});

test('the week survives a restart, and a deleted player leaves the table and the podium', () => {
  const { dir, league, store } = setup();
  league.add('1', MON, 100, noon(MON)); league.add('2', MON, 90, noon(MON)); store.flush();
  const again = new Store(join(dir, 'db.json')), l2 = new Board(again).league;
  assert.deepEqual(l2.table(W).map((q) => q.id), ['1', '2']);
  again.forget('1');
  assert.deepEqual(l2.table(W).map((q) => q.id), ['2']);
  l2.settle(closeOf(W) + GRACE);
  assert.deepEqual(again.data.podium.top, [{ id: '2', v: 90 }]);
  again.forget('2');
  assert.deepEqual(again.data.podium.top, []);
});

test('only runs that the server has played back count', async () => {
  const { board, league, sums } = setup((d) => new Tapes(d)), day = MON + 1, T = noon(day), seed = dailySeed(day);
  const play = (dice: number) => {
    const c = new Climb(day, seed), s = c.sim, r = rng(dice), shots: Shot[] = [];
    let wait = 40;
    for (; !s.dead && c.tick < 120 * 90; c.step(), s.events.length = 0) {
      if (--wait > 0) continue;
      const q = toShot(r() - 0.5 - s.x / 900, -0.4 - r(), 0.55 + r() * 0.45, c.tick);
      if (shoot(s, q)) shots.push(q);
      wait = s.at || s.cannon ? 30 + r() * 90 : 20 + r() * 30;
    }
    return { m: c.metres, tape: pack({ kind: 'c', n: day, seed, end: c.tick, shots, rules: c.rules }) };
  };
  const { m, tape } = Array.from({ length: 12 }, (_, i) => play(i + 1)).sort((a, b) => b.m - a.m)[0];
  const send = async (user: string, metres: number, t: string) => { assert.ok(board.submit(user, board.open(user, day, T), metres, T + 600_000, t)); await board.done; };
  await send('2', m + 500, tape); await send('3', m + 500, ''); await send('4', m, 'junk');
  assert.deepEqual(sums(T), []);
  await send('1', m, tape);
  assert.deepEqual(sums(T), [['Аня', m, 1]]);
  // A made-up record on the daily board does not stop an honest run from counting later.
  await send('2', m, tape);
  assert.deepEqual(sums(T).length, 2);
  assert.equal(league.wants('1', day, m, T), false);
});

test('prizes of the league exist and wait until the player takes them, once a week', async () => {
  for (const p of LEAGUE) assert.equal(WARES.find((w) => keyOf(w.shelf, w.id) === p.key)?.from, 'league');
  Object.assign(globalThis, { location: new URL('http://x/'), window: { setTimeout: () => 0 } });
  const { leagueClaims, save, takeClaim } = await import('../src/game/store.ts');
  const c = leagueClaims([{ w: 5, n: 1, v: 900 }, { w: 6, n: 3, v: 300 }, { w: 7, n: 1, v: 800 }]), was = save.drops, had = [...save.box];
  assert.equal(c.length, 3);
  assert.ok(takeClaim(c[0]) && !takeClaim(c[0]) && takeClaim(c[1]) && takeClaim(c[2]));
  assert.equal(save.drops - was, LEAGUE[0].drops * 2 + LEAGUE[2].drops);
  assert.deepEqual(save.box.map((n, i) => n - had[i]), [0, 1, 2]);
  assert.deepEqual(save.own.filter((k) => k.startsWith('hat:laurel')), ['hat:laurel1', 'hat:laurel3']);
  assert.deepEqual(leagueClaims([{ w: 5, n: 1, v: 900 }]), []);
});
