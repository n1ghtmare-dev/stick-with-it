import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rng } from '../src/core/math.ts';
import { Brain } from '../src/game/brain.ts';
import { DuelSim } from '../src/game/duel.ts';
import { BOXES, PITY, REFUND, WARES, dealsOf, keyOf, roll } from '../src/game/goods.ts';
import { CLASSIC, EMOS, HALF_DAY, ROTATING, setLeft, setOf } from '../src/ui/emotes.ts';

test('every thing is unique and every reaction has a price', () => {
  assert.equal(new Set(WARES.map((w) => keyOf(w.shelf, w.id))).size, WARES.length);
  assert.deepEqual(WARES.filter((w) => w.shelf === 'emo').map((w) => w.id).sort(), EMOS.map((e) => e.id as string).sort());
});

test('chests keep their promises', () => {
  const r = rng(7);
  BOXES.forEach((b, k) => {
    let items = 0;
    for (let i = 0; i < 4000; i++) {
      const l = roll(k, [], 0, r);
      assert.ok(l.drops >= b.drops[0] && l.drops <= b.drops[1]);
      if (!l.item) continue;
      items++;
      assert.ok((!l.item.from || l.item.from === 'box') && b.odds[l.item.rarity] > 0);
    }
    assert.ok(Math.abs(items / 4000 - b.item) < 0.03, `${b.en}: ${items / 4000}`);
  });
  assert.ok(roll(0, [], PITY, () => 0.99).item, 'a streak of empty chests ends');
});

test('nothing drops twice, and a full wardrobe turns into drops', () => {
  const own: string[] = [], r = rng(3);
  for (let i = 0; i < 600; i++) { const { item } = roll(2, own, 0, r); if (!item) { assert.ok(WARES.every((w) => w.rarity === 3 || own.includes(keyOf(w.shelf, w.id))), 'drops instead of a thing only when nothing but legendaries is left'); continue; } const k = keyOf(item.shelf, item.id); assert.ok(!own.includes(k)); own.push(k); }
  assert.equal(own.length, WARES.filter((w) => !w.from || w.from === 'box').length);
  for (let i = 0; i < 50; i++) assert.ok(roll(2, own, 0, r).drops >= BOXES[2].drops[0] + REFUND[1]);
});

test('deals change daily, stay put within a day and never offer owned things', () => {
  const a = dealsOf(20800, ['skin:lava']);
  assert.deepEqual(a, dealsOf(20800, ['skin:lava']));
  assert.notDeepEqual(a.map((d) => d.ware.id), dealsOf(20801, ['skin:lava']).map((d) => d.ware.id));
  for (let d = 0; d < 300; d++) for (const q of dealsOf(d, ['skin:lava'])) assert.ok(keyOf(q.ware.shelf, q.ware.id) !== 'skin:lava' && q.price < q.ware.price && q.price > 0);
  assert.deepEqual(dealsOf(1, WARES.map((w) => keyOf(w.shelf, w.id))), []);
});

test('reactions change twice a day: five different ones, nothing in common with the last set, everything comes back', () => {
  const t0 = Date.UTC(2026, 11, 23, 0), seen = new Set<number>();
  let was: number[] = [];
  for (let p = 0; p < 30; p++) {
    const s = setOf(t0 + p * HALF_DAY);
    assert.equal(new Set(s).size, 5);
    assert.equal(s.filter((e) => e < CLASSIC).length, 2);
    assert.ok(s.every((e) => e < ROTATING && !was.includes(e)));
    s.forEach((e) => seen.add(e)); was = s;
  }
  assert.equal(seen.size, ROTATING);
  // Noon in Moscow is 9:00 UTC.
  const noon = Date.UTC(2026, 11, 23, 9);
  assert.notDeepEqual(setOf(noon - 1), setOf(noon));
  assert.equal(setLeft(noon - 1000), 1000);
});

test('nobody starts a duel under a rock', () => {
  for (let seed = 1; seed <= 40; seed++) for (const side of [0, 1]) {
    const d = new DuelSim(seed, 0, 300);
    d.local = true; d.advance(60);
    if (side) d.inject(0, 0, -1, 1); else d.input(0, 0, -1, 1);
    let top = 0;
    for (let i = 0; i < 12; i++) { d.advance(d.tick + 10); top = Math.max(top, -d.f[side].y); }
    assert.ok(top > 130, `seed ${seed}, side ${side}: ${top}`);
  }
});

test('the training rival can climb', () => {
  const m = Array.from({ length: 12 }, (_, i) => {
    const d = new DuelSim(i + 1, 0, 500), b = new Brain(d, 1, i);
    d.local = true;
    for (let t = 0; t < 120 * 60 && !d.f[1].dead; t += 2) { d.advance(t); b.think(1 / 60); d.out.length = 0; }
    return d.f[1].metres;
  }).sort((a, b) => a - b);
  assert.ok(m[6] >= 15, m.join());
});

test('presents for friends wait to be taken and come only once', async () => {
  // The save module expects a browser around it.
  Object.assign(globalThis, { location: new URL('http://x/'), window: { setTimeout: () => 0 } });
  const { refClaims, refCount, save, takeClaim } = await import('../src/game/store.ts');
  const f = (n: number, ok = true) => ({ k: 'k' + n, name: 'F' + n, ok }), refs = { code: 'ABCDEF', by: 'Аня', list: [f(1), f(2, false), f(3), f(4)] };
  const c = refClaims(refs), was = save.drops;
  assert.deepEqual(c.map((q) => q.id), ['in', 'r:k1', 'r:k3', 'r:k4', 'rs3']);
  assert.equal(save.drops, was, 'nothing is given before the player takes it');
  assert.ok(takeClaim(c[1]) && !takeClaim(c[1]));
  assert.deepEqual([save.drops - was, save.box[1], refCount(refs)], [200, 1, 3]);
  assert.ok(takeClaim(c[4]) && save.own.includes('hat:hearts'));
  assert.deepEqual(refClaims(refs).map((q) => q.id), ['in', 'r:k3', 'r:k4']);
  assert.equal(refCount({ ...refs, list: [] }), 1, 'a friend who has left the game still counts once rewarded');
});
