import assert from 'node:assert/strict';
import { test } from 'node:test';

// The save module expects a browser around it.
const disk: Record<string, string> = {};
Object.assign(globalThis, { location: new URL('http://x/'), window: { setTimeout: () => 0 } });
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => disk[k] ?? null, setItem: (k: string, v: string) => { disk[k] = v; } } });
const S = await import('../src/game/store.ts');
const blank = structuredClone(S.save), at = (part: Partial<typeof blank> = {}) => ({ ...structuredClone(blank), ...part });

test('the first visit is not a returning one, the next is', async () => {
  await S.loadSave();
  assert.equal(S.returning, false);
  S.persist();
  assert.equal(S.returning, false, 'still the same visit');
  await S.loadSave();
  assert.equal(S.returning, true);
  delete disk['stick-with-it'];
  await S.loadSave();
  assert.equal(S.returning, true, 'left the first time before anything was saved');
  delete disk['stick-seen']; disk['stick-with-it'] = '{"v":1,"ts":5}';
  await S.loadSave();
  assert.equal(S.returning, true, 'played before this feature or on another phone');
});

test('the icon is offered once, from the second visit on, and only where icons exist', () => {
  for (const s of ['missed', 'unknown']) {
    assert.equal(S.homeStep(at(), s, false), '');
    assert.equal(S.homeStep(at(), s, true), 'offer');
    assert.equal(S.homeStep(at({ home: 1 }), s, true), '');
  }
  assert.equal(S.homeStep(at(), '', true), '');
  // A save from before this feature has no such field.
  assert.equal(S.homeStep(S.parse('{"v":1,"ts":5}')!, 'missed', true), 'offer');
});

test('the chest is for the icon: a phone that can tell decides, an iPhone takes the word', () => {
  assert.equal(S.homeStep(at(), 'added', false), 'gift');
  assert.equal(S.homeStep(at({ home: 1 }), 'added', true), 'gift');
  assert.equal(S.homeStep(at({ home: 2 }), 'missed', true), '');
  assert.equal(S.homeStep(at({ home: 2 }), 'unknown', true), 'gift');
  assert.equal(S.homeStep(at({ home: 2 }), '', true), '');
});

test('one chest for one player, on any number of phones', () => {
  const had = S.save.box[S.HOME.box];
  assert.equal(S.takeClaim(S.HOME), true);
  assert.equal(S.takeClaim(S.HOME), false);
  assert.equal(S.save.box[S.HOME.box], had + 1);
  const both = S.merge(at({ ts: 9 }), at({ ts: 3, home: 2, got: ['home'] }));
  assert.equal(both.home, 2);
  assert.equal(S.homeStep(both, 'added', true), '');
});
