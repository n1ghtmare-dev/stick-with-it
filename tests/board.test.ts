import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Board } from '../server/board.ts';
import { Store } from '../server/store.ts';
import { nextTarget } from '../src/ui/standing.ts';

const DAY = 20800, T = DAY * 86400000 + 3600000;
function setup() {
  const store = new Store(join(tmpdir(), `board-${process.pid}-${Math.random()}.json`));
  store.flush = () => {};
  ['Аня', 'Боря', 'Вика'].forEach((n, i) => store.touch(String(i + 1), n, 'ru'));
  const b = new Board(store);
  const play = (u: number, m: number, sec = 60, day = DAY, at = T) => b.submit(String(u), b.open(String(u), day, at), m, at + sec * 1000);
  return { store, b, play };
}

test('a 10 m run preserves both 10,000 m records and their original timestamps', () => {
  const { b, play, store } = setup();
  assert.ok(play(1, 10_000, 1100));
  assert.ok(play(1, 10, 10, DAY, T + 1200_000));
  for (const kind of ['day', 'climb'] as const) {
    assert.equal(b.view(kind, DAY, '1', false).me?.v, 10_000);
  }
  assert.deepEqual(store.data.users['1'].best, [10_000, T + 1100_000]);
  assert.deepEqual(store.data.days[DAY]['1'], [10_000, T + 1100_000]);
});

test('best results are ranked, ties go to the first', () => {
  const { b, play } = setup();
  assert.ok(play(1, 100)); assert.ok(play(2, 150, 60, DAY, T + 1e6)); assert.ok(play(3, 150, 60, DAY, T + 2e6)); assert.ok(play(1, 80));
  const v = b.view('day', DAY, '1', false);
  assert.deepEqual(v.top.map((r) => [r.n, r.name, r.v]), [[1, 'Боря', 150], [2, 'Вика', 150], [3, 'Аня', 100]]);
  assert.deepEqual([v.me?.n, v.total], [3, 3]);
  assert.deepEqual(nextTarget(v, 100), { metres: 151, place: 1 });
  assert.equal(b.view('climb', DAY, '1', false).me?.v, 100);
});

test('one metre enters the daily board, a tie needs another metre and a weaker retry keeps the best', () => {
  const { b, play } = setup();
  assert.equal(play(1, 0), false);
  assert.equal(b.view('day', DAY, '1', false).me, null);
  assert.ok(play(2, 1));
  assert.ok(play(1, 1, 60, DAY, T + 1000));
  const v = b.view('day', DAY, '1', false);
  assert.equal(v.me?.n, 2);
  assert.deepEqual(nextTarget(v, 1), { metres: 2, place: 1 });
  assert.ok(play(1, 2));
  assert.ok(play(1, 1));
  const won = b.view('day', DAY, '1', false);
  assert.equal(won.me?.n, 1);
  assert.equal(won.me?.v, 2);
  assert.deepEqual(nextTarget(won, 2), { metres: 3, place: 0 });
});

test('no invented opponent when offline, below the visible board or ahead locally', () => {
  const { b, play } = setup();
  play(1, 10); play(2, 12);
  const v = b.view('day', DAY, '1', false);
  assert.deepEqual(nextTarget(v, 10), { metres: 13, place: 1 });
  assert.deepEqual(nextTarget({ ...v, top: [] }, 10), { metres: 11, place: 0 });
  assert.deepEqual(nextTarget(v, 20), { metres: 21, place: 0 });
  assert.deepEqual(nextTarget(null, 5), { metres: 6, place: 0 });
});

test('the daily board starts empty every day and free climbs stay out of it', () => {
  const { b, play } = setup();
  play(1, 100); play(2, 300, 60, 0);
  assert.equal(b.view('day', DAY, '2', false).total, 1);
  assert.equal(b.view('day', DAY + 1, '2', false).total, 0);
  assert.equal(b.view('climb', DAY, '2', false).me?.n, 1);
});

test('impossible, reused, foreign and out-of-date results are refused', () => {
  const { b, play } = setup();
  assert.equal(play(1, 5000, 10), false);
  assert.equal(play(1, 50.5), false);
  assert.equal(b.open('1', DAY + 5, T), '');
  const run = b.open('1', 0, T);
  assert.equal(b.submit('2', run, 50, T + 60000), false);
  assert.equal(b.submit('1', run, 50, T + 60000), true);
  assert.equal(b.submit('1', run, 60, T + 60000), false);
});

test('friends view and cups of random duels', () => {
  const { b, play, store } = setup();
  play(1, 100); play(2, 200); play(3, 300);
  store.befriend('1', '2');
  assert.deepEqual(b.view('day', DAY, '1', true).top.map((r) => r.name), ['Боря', 'Аня']);
  store.rate('1', '2'); store.rate('1', '3'); store.rate('g1', '2');
  assert.deepEqual(b.view('rank', DAY, '1', false).top.map((r) => [r.name, r.v, r.me]), [['Аня', store.data.users['1'].cups, true]]);
});
