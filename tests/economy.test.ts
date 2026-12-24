import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rng } from '../src/core/math.ts';
import { BOXES, HUNTED, JAR, LUCK, PITY, PRICES, REFUND, WARES, chancesOf, dealsOf, jarPay, keyOf, rarityOf, roll } from '../src/game/goods.ts';
import type { Ware } from '../src/game/goods.ts';
import { PRIZES, PROFILES, survey } from '../tools/economy.ts';

// The save module expects a browser around it.
const disk: Record<string, string> = {};
Object.assign(globalThis, { location: new URL('http://x/'), window: { setTimeout: () => 0 } });
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => disk[k] ?? null, setItem: (k: string, v: string) => { disk[k] = v; } } });
const S = await import('../src/game/store.ts');
const blank = structuredClone(S.save), reset = (part: Partial<typeof blank> = {}) => Object.assign(S.save, structuredClone(blank), part);
const key = (w: Ware) => keyOf(w.shelf, w.id), keys = (f: (w: Ware) => boolean) => WARES.filter(f).map(key), hunted = HUNTED.map(key);
/** Runs with the given numbers instead of real chance. */
const fixed = <T>(rnd: () => number, f: () => T): T => { const was = Math.random; Math.random = rnd; try { return f(); } finally { Math.random = was; } };

test('the price tells the rarity, and a legendary has no price', () => {
  for (const w of WARES) {
    assert.equal(w.price, w.from ? 0 : PRICES[w.rarity], key(w));
    assert.equal(w.rarity === 3, !!w.from, key(w));
  }
  assert.deepEqual(PRICES.map((p) => rarityOf(p)), [0, 1, 2]);
  assert.deepEqual(hunted.sort(), ['hat:duck', 'hat:unicorn', 'hat:wizard', 'skin:aurora', 'skin:gold', 'skin:pearl', 'skin:rainbow', 'trail:comet', 'trail:gem', 'trail:rainbow']);
  assert.deepEqual(keys((w) => w.from === 'feat').sort(), ['hat:crown', 'skin:void']);
});

test('deals take 20 to 40 percent off and never offer a legendary', () => {
  for (let d = 0; d < 300; d++) {
    const deals = dealsOf(d, []);
    assert.equal(deals.length, 3);
    for (const q of deals) assert.ok(q.ware.rarity < 3 && [20, 30, 40].includes(q.off) && q.price === (q.ware.price * (100 - q.off)) / 100, `day ${d}: ${key(q.ware)}`);
  }
});

test('the chances shown to the player are the true ones', () => {
  const r = rng(11), n = 40000;
  BOXES.forEach((b, k) => {
    const seen = [0, 0, 0, 0], told = chancesOf(k);
    for (let i = 0; i < n; i++) { const { item } = roll(k, [], 0, r); if (item) seen[item.rarity]++; }
    seen.forEach((s, q) => assert.ok(Math.abs((s / n) * 100 - told[q]) < 0.8 && (told[q] > 0 || !s), `${b.en}, ${q}: ${(s / n) * 100} against ${told[q]}`));
    assert.ok(Math.abs(told.reduce((a, c) => a + c) - b.item * 100) < 0.05);
  });
});

test('luck grows with every chest and a legendary comes when it is full at the latest', () => {
  BOXES.forEach((b, k) => {
    const r = rng(k + 5);
    let luck = 0, sure = 0;
    for (let i = 0; i < 5000; i++) {
      const l = roll(k, [], 0, r, luck), full = luck + b.luck >= LUCK;
      assert.equal(l.sure, full);
      assert.equal(l.luck, l.item?.rarity === 3 ? 0 : luck + b.luck);
      if (full) { sure++; assert.equal(l.item?.rarity, 3); }
      assert.ok(l.luck < LUCK);
      luck = l.luck;
    }
    assert.ok(sure > 0, b.en);
  });
  assert.equal(roll(0, [], 0, () => 0.99, LUCK - 1).item?.rarity, 3, 'even a chest that would have been empty');
});

test('a legendary is the one the player hunts for', () => {
  const r = rng(21), others = new Set<string>();
  for (const k of hunted) for (let i = 0; i < 20; i++) assert.equal(key(roll(i % 3, [], 0, r, LUCK, k).item!), k);
  for (let i = 0; i < 3000; i++) { const { item } = roll(2, [], 0, r, 0, 'skin:gold'); if (item?.rarity === 3) assert.equal(key(item), 'skin:gold'); }
  // An owned, unknown or unreachable target is no target.
  for (const k of ['skin:gold', 'skin:nope', 'hat:crown', 'skin:lava', '']) for (let i = 0; i < 60; i++) {
    const got = key(roll(2, ['skin:gold'], 0, r, LUCK, k).item!);
    assert.ok(hunted.includes(got) && got !== 'skin:gold');
    others.add(got);
  }
  assert.equal(others.size, hunted.length - 1);
});

test('a legendary never stands in for another rarity, and nothing left turns into drops', () => {
  const plain = keys((w) => w.rarity < 3), most = (k: number) => BOXES[k].drops[1], r = rng(31);
  // Numbers for: drops, a thing or not, which rarity, which thing.
  const seq = (...v: number[]) => { let i = 0; return () => v[i++] ?? 0; };
  for (const [kind, at, want] of [[0, 0.1, 0], [0, 0.8, 1], [1, 0.85, 2], [2, 0.99, 3]] as const) {
    const l = roll(kind, [...plain, ...(want === 3 ? hunted : [])], 0, seq(1, 0, at), 5);
    assert.deepEqual([l.item, l.drops, l.refund, l.luck], [null, most(kind) + REFUND[want], REFUND[want], want === 3 ? 0 : 5 + BOXES[kind].luck]);
  }
  for (let i = 0; i < 2000; i++) { const l = roll(i % 3, plain, 0, r); assert.ok(!l.item || l.item.rarity === 3); }
  // The closest rarity comes instead, a better one first.
  assert.equal(roll(0, keys((w) => w.rarity === 0), 0, seq(0, 0, 0.1)).item?.rarity, 1);
  assert.equal(roll(0, keys((w) => w.rarity === 1), 0, seq(0, 0, 0.8)).item?.rarity, 2);
  assert.equal(roll(2, keys((w) => w.rarity === 2), 0, seq(0, 0, 0.6)).item?.rarity, 1);
  // With every legendary owned the luck rests, and its share goes to the best of the other things: a chest that promises a thing keeps the word.
  assert.equal(roll(2, hunted, 0, seq(0, 0, 0.99)).item?.rarity, 2);
  assert.equal(roll(2, [...hunted, ...keys((w) => w.rarity === 2)], 0, seq(0, 0, 0.99)).item?.rarity, 1);
  for (let i = 0; i < 1000; i++) assert.ok(roll(2, hunted, 0, r).item && roll(i % 2, hunted, PITY, r).item);
  for (let i = 0; i < 300; i++) { const l = roll(i % 3, hunted, 0, r, 90); assert.ok(!l.sure && l.luck === 0 && l.item?.rarity !== 3); }
});

test('opening a chest saves the luck and ends the hunt', () => {
  reset({ box: [3, 0, 0] });
  S.setHunt('skin:gold');
  assert.equal(S.save.hunt, 'skin:gold');
  fixed(() => 0.99, () => S.openBox(0));
  assert.deepEqual([S.save.luck, S.save.dry, S.save.hunt], [BOXES[0].luck, 1, 'skin:gold']);
  S.save.luck = LUCK - 1;
  const l = S.openBox(0)!;
  assert.ok(l.sure && key(l.item!) === 'skin:gold' && S.save.own.includes('skin:gold'));
  assert.deepEqual([S.save.luck, S.save.dry, S.save.hunt], [0, 0, '']);
  for (const k of ['skin:gold', 'hat:crown', 'skin:lava', 'nope', '']) { S.setHunt(k); assert.equal(S.save.hunt, ''); }
  S.setHunt('hat:duck'); S.setHunt('');
  assert.equal(S.save.hunt, '');
  // Drops in place of a thing are not an empty chest.
  reset({ box: [1, 0, 0], dry: 2, own: WARES.map(key) });
  assert.ok(fixed(() => 0, () => S.openBox(0))!.refund);
  assert.equal(S.save.dry, 0);
});

test('the jar of the day: full pay, then every fifth, one chest', () => {
  assert.deepEqual([0, 1, JAR.size, JAR.size + JAR.part - 1, JAR.size + JAR.part, JAR.size * 2].map(jarPay), [0, 1, JAR.size, JAR.size, JAR.size + 1, JAR.size + JAR.size / JAR.part]);
  reset();
  assert.deepEqual([S.earn(JAR.size - 1), S.jarOf()], [{ paid: JAR.size - 1, full: null }, JAR.size - 1]);
  const e = S.earn(1);
  assert.deepEqual([e.paid, e.full?.box, S.save.box[JAR.box], S.jarOf()], [1, JAR.box, 1, JAR.size]);
  let sum = 0;
  for (let i = 0; i < 1000; i++) { const q = S.earn(1); assert.equal(q.full, null); sum += q.paid; }
  assert.deepEqual([sum, S.save.drops, S.save.box[JAR.box], S.jarOf()], [1000 / JAR.part, JAR.size + 1000 / JAR.part, 1, JAR.size]);
  // At once, and in uneven handfuls: the same money and still a single chest.
  reset();
  const all = S.earn(JAR.size + 1000);
  assert.ok(all.full && all.paid === JAR.size + sum && S.save.box[JAR.box] === 1);
  reset();
  for (const n of [7, 250, 130, 3, 0, 410, 500]) S.earn(n);
  assert.deepEqual([S.save.drops, S.save.box[JAR.box]], [jarPay(1300), 1]);
  // Tomorrow the jar is empty again.
  S.save.jar = [S.today() - 1, 5000];
  assert.equal(S.jarOf(), 0);
  assert.ok(S.earn(JAR.size).full && S.save.box[JAR.box] === 2);
});

test('stars are paid past the jar, repeated finishes through it', () => {
  reset({ jar: [S.today(), JAR.size - 1] });
  const a = S.finishLevel(0, 7, 5, 9000);
  assert.deepEqual([a.reward, a.gained, a.full?.box, S.save.drops, S.save.box[JAR.box]], [51, 7, JAR.box, 51, 1]);
  const b = S.finishLevel(0, 7, 5, 9000), c = S.finishLevel(0, 7, 5, 9000);
  assert.deepEqual([b.reward + c.reward, b.full, S.save.drops, S.save.jar[1]], [1, null, 52, JAR.size + 8]);
  reset();
  assert.equal(S.finishLevel(0, 7, 5, 9000).reward, 53);
});

test('feats give their things once, also to those who did them long ago', () => {
  reset({ ach: ['s90', 'c1000', 'first'] });
  const got = S.progressGifts();
  assert.deepEqual(got.map((p) => p.key), ['hat:crown', 'skin:void']);
  assert.ok(S.save.own.includes('hat:crown') && S.save.own.includes('skin:void'));
  assert.deepEqual([S.progressGifts(), S.save.drops], [[], 0]);
  // Bought in the old shop: nothing to show, and nothing to give later either.
  reset({ ach: ['s90'], own: ['drop', '', 'hat:crown'] });
  assert.deepEqual(S.progressGifts(), []);
  assert.ok(S.save.got.includes('a:s90') && S.save.own.filter((k) => k === 'hat:crown').length === 1);
  // The chest for 90 stars is another present.
  reset({ ach: ['s90'], lv: Array.from({ length: 30 }, () => [7, 1, 1] as [number, number, number]) });
  assert.equal(S.progressGifts().length, 5 + 6 + 1);
  for (const a of S.ACHS) if (a.key) assert.ok(keys((w) => w.from === 'feat').includes(a.key));
});

test('duels give one chest a day, and the wins above it are not put off', () => {
  reset({ stat: { ...blank.stat, duel: 2 } });
  assert.deepEqual(S.progressGifts(), []);
  S.save.stat.duel = 3;
  assert.deepEqual([S.progressGifts().length, S.save.box[0], S.save.duelBox], [1, 1, S.today()]);
  for (S.save.stat.duel = 4; S.save.stat.duel < 32; S.save.stat.duel++) assert.deepEqual(S.progressGifts(), []);
  assert.equal(S.save.box[0], 1);
  // Tomorrow: nothing for the old wins, a chest for the next three.
  S.save.duelBox--;
  assert.deepEqual(S.progressGifts(), []);
  S.save.stat.duel = 33;
  assert.deepEqual([S.progressGifts().length, S.save.box[0]], [1, 2]);
  // Many wins that come at once are still a single chest.
  reset({ stat: { ...blank.stat, duel: 90 } });
  assert.deepEqual([S.progressGifts().length, S.save.box[0], S.progressGifts().length], [1, 1, 0]);
});

test('an old save loads and gets the new fields', async () => {
  const { luck: _l, hunt: _h, jar: _j, ...old } = structuredClone(blank);
  disk['stick-with-it'] = JSON.stringify({ ...old, drops: 777, own: ['drop', '', 'skin:void', 'skin:gold'], box: [0, 0, 1] });
  await S.loadSave();
  assert.deepEqual([S.save.drops, S.save.luck, S.save.hunt, S.save.jar, S.save.own.length], [777, 0, '', [0, 0], 4]);
  assert.ok(S.openBox(2) && S.save.luck < LUCK);
  assert.equal(S.earn(10).paid, 10);
  reset();
});

test('two devices agree on the jar, the luck and the hunt', () => {
  const s = (ts: number, part: Partial<typeof blank>) => ({ ...structuredClone(blank), ts, ...part });
  const a = s(2, { luck: 8, hunt: 'skin:gold', jar: [50, 120] }), b = s(1, { luck: 40, hunt: 'hat:duck', jar: [50, 310] });
  for (const m of [S.merge(a, b), S.merge(b, a)]) assert.deepEqual([m.luck, m.hunt, m.jar], [8, 'skin:gold', [50, 120]]);
  // The jar goes with the wallet it has filled: otherwise a full jar could come without its drops and its chest.
  const full = s(1, { drops: 1300, box: [1, 0, 0], jar: [50, 300] }), idle = s(2, { drops: 1000, jar: [50, 0] }), m = S.merge(full, idle);
  assert.deepEqual([m.drops, m.box, m.jar], [1000, [0, 0, 0], [50, 0]]);
  assert.equal(S.merge(a, s(1, { own: ['drop', '', 'skin:gold'] })).hunt, '', 'the target has dropped on the other device');
});

test('the pace of the game is what the design promises', () => {
  assert.deepEqual(PRIZES, Object.fromEntries(S.ACHS.map((a) => [a.id, a.prize])));
  const [casual, regular, marathon] = PROFILES.map((p, i) => survey(p, 200, [30, 100, 60][i]));
  for (const r of [casual, regular, marathon]) {
    assert.equal(r.first[0].mid, 1);
    assert.ok(r.first[1].p90 <= 3, `rare: ${r.first[1].p90}`);
    assert.ok(r.first[2].p90 <= 7, `epic: ${r.first[2].p90}`);
  }
  assert.ok(regular.first[3].p90 <= 14, `first legendary: ${regular.first[3].p90}`);
  assert.ok(regular.gap.p10 >= 5 && regular.gap.p90 <= 10, `between: ${JSON.stringify(regular.gap)}`);
  assert.ok(marathon.all.mid >= 21 && marathon.all.p10 >= 20, `everything: ${JSON.stringify(marathon.all)}`);
});
