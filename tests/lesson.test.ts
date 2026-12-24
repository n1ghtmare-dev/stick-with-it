import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Climb } from '../src/game/climb.ts';

Object.assign(globalThis, { location: { hash: '', search: '' } });
const { airLesson, merge, save } = await import('../src/game/store.ts');

test('the mid-air lesson is for those who have not jumped in mid-air yet', () => {
  const fresh = structuredClone(save), show = (s: object, launches: number) => airLesson({ ...fresh, ...s }, launches);
  // Nothing before the first launch: one thing at a time. Later it gives up instead of nagging.
  assert.deepEqual([0, 1, 6, 7].map((n) => show({}, n)), [false, true, true, false]);
  assert.equal(show({ air: true }, 1), false);
  // Level 11 cannot be finished without it; a skipped level teaches nothing.
  const lv = Array.from({ length: 11 }, () => [1, 5, 900]);
  assert.equal(show({ lv }, 1), false);
  assert.equal(show({ lv: [...lv.slice(0, 10), [0, 0, 0]] }, 1), true);
  // Learned on one device, known on both, whichever save is newer.
  assert.equal(merge({ ...fresh, ts: 2 }, { ...fresh, ts: 1, air: true }).air, true);
});

test('a climb gives the jump the lesson asks for', () => {
  const c = new Climb(0, 42), s = c.sim, seen: string[] = [];
  const step = () => { c.step(); seen.push(...s.events.map((e) => e.type)); s.events.length = 0; };
  for (let i = 0; i < 120 && !s.at; i++) step();
  assert.ok(s.launch(0, -1, 0.6));
  for (let i = 0; i < 20; i++) step();
  assert.ok(!s.at && s.launch(0, -1, 0.6));
  step();
  assert.deepEqual(seen.filter((e) => e === 'launch' || e === 'air'), ['launch', 'air']);
});
