/**
 * Plays the economy for hundreds of made-up players and shows when they get their things.
 * Chests, prices, the jar and the presents are the real ones. Friends are left out. Usage: node tools/economy.ts [players] [days]
 */
import { rng } from '../src/core/math.ts';
import { BOXES, HUNTED, JAR, RANK_GIFTS, WARES, WEEK, dealsOf, jarPay, keyOf, roll } from '../src/game/goods.ts';
import type { Ware } from '../src/game/goods.ts';
import { LEVELS, PER_WORLD } from '../src/game/levels.ts';

export interface Profile {
  name: string; /** Minutes a day. */ min: number; /** Drops a minute in climbs, before the jar. */ rate: number;
  /** New levels a day, chance of each extra star at the first try, stars earned a day by replaying afterwards. */ levels: number; skill: number; polish: number;
  duels: number; /** Days for one step of the rank, and the highest step. */ rank: [days: number, top: number];
  /** So many rarities the player first buys in the shop, from common up, and then the share of savings that goes to legendary chests. */ ladder: number; hunt: number;
  /** Days of the achievements that do not follow from levels and duels. */ feats: Record<string, number>;
}
export const PROFILES: Profile[] = [
  { name: 'casual', min: 10, rate: 50, levels: 2.2, skill: 0.4, polish: 0.3, duels: 0.5, rank: [20, 2], ladder: 3, hunt: 0.7, feats: { c100: 4, f1: 5, d50: 6, l1000: 14, c300: 45, f10: 60 } },
  { name: 'regular', min: 20, rate: 70, levels: 2.2, skill: 0.5, polish: 1, duels: 2, rank: [10, 4], ladder: 3, hunt: 0.75, feats: { c100: 1, f1: 3, d50: 3, l1000: 7, c300: 12, f10: 25, f30: 90 } },
  // The worst case for the length of the game: nothing but the hunt from the first day.
  { name: 'marathon', min: 180, rate: 90, levels: 6, skill: 0.6, polish: 5, duels: 10, rank: [4, 6], ladder: 0, hunt: 1, feats: { c100: 1, f1: 1, d50: 1, l1000: 1, c300: 2, f10: 4, f30: 12, c1000: 15 } },
];
/** Prizes of the achievements by id, the same as in ACHS (a test compares them). */
export const PRIZES: Record<string, number> = { first: 20, w1: 50, w3: 100, w5: 300, s30: 100, s90: 1000, c100: 40, c300: 150, c1000: 600, f1: 40, f10: 250, f30: 800, v1: 50, v10: 300, d50: 50, l1000: 150 };
const LEVEL_MIN = 2, DUEL_MIN = 2.5;

/** Days of the first thing of each rarity and of every legendary out of a chest; Infinity when it has not happened. */
export interface Life { first: [number, number, number, number]; legs: number[]; all: number }
export function live(p: Profile, seed: number, days = 180): Life {
  const r = rng(seed * 7919 + 13), own: string[] = [], box = [0, 0, 0], done = new Set<string>(), first: Life['first'] = [Infinity, Infinity, Infinity, Infinity], legs: number[] = [];
  let drops = 0, dry = 0, luck = 0, hunt = '', level = 0, stars = 0, wins = 0, day = 1;
  const once = (id: string, f: () => void) => { if (!done.has(id)) { done.add(id); f(); } }, prize = (id: string) => once(id, () => { drops += PRIZES[id]; });
  const take = (w: Ware) => { own.push(keyOf(w.shelf, w.id)); first[w.rarity] = Math.min(first[w.rarity], day); };
  const open = () => box.forEach((_, kind) => {
    for (; box[kind]; box[kind]--) {
      // The favourite is chosen by taste, so any of the missing ones will do.
      if (!hunt || own.includes(hunt)) { const left = HUNTED.map((w) => keyOf(w.shelf, w.id)).filter((k) => !own.includes(k)); hunt = left[Math.floor(r() * left.length)] ?? ''; }
      const l = roll(kind, own, dry, r, luck, hunt);
      drops += l.drops; luck = l.luck; dry = l.item || l.refund ? 0 : dry + 1;
      if (l.item) { take(l.item); if (l.item.rarity === 3) legs.push(day); }
    }
  });
  /** What the player saves for: 0..2 is a thing of that rarity, 3 is a legendary chest. */
  const wish = () => (r() < p.hunt ? 3 : r() < 0.5 ? 2 : 1);
  let next = wish();
  for (; day <= days && legs.length < HUNTED.length; day++) {
    let min = p.min * (0.6 + r() * 0.8), raw = 0;
    box[WEEK[(day - 1) % 7]]++;
    // Levels: 15 for the finish, 15 for the drops, 20 for the jumps, and 3 for any finish through the jar.
    for (const to = Math.min(LEVELS.length, Math.floor(day * p.levels)); level < to; level++) {
      const gems = r() < p.skill, par = r() < p.skill;
      drops += 15 + (gems ? 15 : 0) + (par ? 20 : 0); stars += 1 + +gems + +par; raw += 3; min -= LEVEL_MIN;
      if ((level + 1) % PER_WORLD === 0) box[1]++;
    }
    if (level === LEVELS.length) for (let n = Math.floor(p.polish + r()); n > 0 && stars < LEVELS.length * 3; n--) { stars++; drops += 17; raw += 3; min -= LEVEL_MIN; }
    for (let s = 15; s <= stars; s += 15) once(`*${s}`, () => box[s % 45 ? 0 : 2]++);
    for (let n = Math.floor(p.duels + r()), paid = false; n > 0; n--) { const win = r() < 0.5; raw += win ? 40 : 10; min -= DUEL_MIN; if (win && ++wins % 3 === 0 && !paid) { paid = true; box[0]++; } }
    for (let t = 1; t <= Math.min(p.rank[1], Math.floor(day / p.rank[0])); t++) once(`k${t}`, () => box[RANK_GIFTS[t].box]++);
    for (const [id, ok] of [['first', level > 0], ['w1', level >= 6], ['w3', level >= 18], ['w5', level >= 30], ['s30', stars >= 30], ['s90', stars >= 90], ['v1', wins > 0], ['v10', wins >= 10]] as const) if (ok) prize(id);
    for (const id in p.feats) if (day >= p.feats[id]) prize(id);
    raw += Math.round(Math.max(0, min) * p.rate);
    drops += jarPay(raw); if (raw >= JAR.size) box[JAR.box]++;
    open();
    for (;;) {
      let goal = next;
      for (let k = p.ladder - 1; k >= 0; k--) if (first[k] > day) goal = k;
      // A sensible buyer looks at the discounts first. When everything of the rarity is owned, a chest is next.
      const deal = goal < 3 ? dealsOf(day, own).filter((d) => d.ware.rarity === goal).sort((a, b) => a.price - b.price)[0] : null, ware = deal?.ware ?? WARES.find((w) => w.price && w.rarity === goal && !own.includes(keyOf(w.shelf, w.id)));
      const price = ware ? deal?.price ?? ware.price : BOXES[2].price;
      if (drops < price) break;
      drops -= price;
      if (ware) take(ware); else { box[2]++; open(); }
      next = wish();
    }
  }
  return { first, legs, all: legs[HUNTED.length - 1] ?? Infinity };
}

const at = (list: number[], q: number) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * q))];
/** Median, the luckiest tenth and the unluckiest tenth. */
export interface Spread { mid: number; p10: number; p90: number }
const spread = (list: number[]): Spread => ({ mid: at(list, 0.5), p10: at(list, 0.1), p90: at(list, 0.9) });
export interface Report { first: [Spread, Spread, Spread, Spread]; /** Days between legendaries after the first one. */ gap: Spread; week: Spread; all: Spread }
export function survey(p: Profile, players = 200, days = 180): Report {
  const lives = Array.from({ length: players }, (_, i) => live(p, i + 1, days));
  return {
    first: [0, 1, 2, 3].map((k) => spread(lives.map((l) => l.first[k]))) as Report['first'],
    gap: spread(lives.map((l) => (l.legs.length > 1 ? (l.legs[l.legs.length - 1] - l.legs[0]) / (l.legs.length - 1) : Infinity))),
    week: spread(lives.map((l) => (l.legs.length * 7) / Math.min(l.all, days))), all: spread(lives.map((l) => l.all)),
  };
}

if (import.meta.main) {
  const [players = 200, days = 180] = process.argv.slice(2).map(Number), n = (v: number) => (v === Infinity ? `>${days}` : `${+v.toFixed(1)}`), f = (s: Spread) => `${n(s.mid)} (${n(s.p10)}..${n(s.p90)})`;
  console.log(`${players} players, ${days} days at most. Median (p10..p90)`);
  console.table(Object.fromEntries(PROFILES.map((p) => { const r = survey(p, players, days); return [p.name, { 'common, day': f(r.first[0]), 'rare, day': f(r.first[1]), 'epic, day': f(r.first[2]), 'legendary, day': f(r.first[3]), 'days between': f(r.gap), 'a week': f(r.week), 'all 10, day': f(r.all) }]; })));
}
