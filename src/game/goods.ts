/** Everything that can be bought, won or earned, and what chests are made of. No DOM and no drawing here. */
import { rng } from '../core/math.ts';

export type Fx = 'none' | 'rainbow' | 'lava' | 'galaxy' | 'gold' | 'ghost' | 'melon' | 'toxic' | 'frost' | 'storm' | 'aurora' | 'void' | 'pearl' | 'neon' | 'tide';
/** Where a thing comes from when money cannot buy it: chests, friends, ranks, the weekly league or a feat. */
export type From = 'box' | 'ref' | 'rank' | 'league' | 'feat';
interface Good { id: string; ru: string; en: string; price: number; from?: From }
export interface Skin extends Good { a: number; b: number; fx: Fx }
export interface Hat extends Good { w: number; dy: number }
export type Trail = Good;

export const SKINS: Skin[] = [
  { id: 'drop', ru: 'Капля', en: 'Droplet', price: 0, a: 0x35dcff, b: 0x1178ff, fx: 'none' },
  { id: 'lime', ru: 'Лайм', en: 'Lime', price: 200, a: 0xc6f24e, b: 0x3fae3a, fx: 'none' },
  { id: 'peach', ru: 'Персик', en: 'Peach', price: 200, a: 0xffc38a, b: 0xff6a6a, fx: 'none' },
  { id: 'mint', ru: 'Мята', en: 'Mint', price: 200, a: 0xc4ffe6, b: 0x2cc09b, fx: 'none' },
  { id: 'grape', ru: 'Виноград', en: 'Grape', price: 200, a: 0xc79bff, b: 0x6a3be0, fx: 'none' },
  { id: 'bubble', ru: 'Жвачка', en: 'Bubblegum', price: 200, a: 0xffa6d8, b: 0xff4a9d, fx: 'none' },
  { id: 'cherry', ru: 'Вишня', en: 'Cherry', price: 200, a: 0xff6f7d, b: 0xa3103a, fx: 'none' },
  { id: 'honey', ru: 'Мёд', en: 'Honey', price: 200, a: 0xffd76a, b: 0xe07a10, fx: 'none' },
  { id: 'milk', ru: 'Молоко', en: 'Milk', price: 200, a: 0xffffff, b: 0xb9cbe6, fx: 'none' },
  { id: 'ink', ru: 'Клякса', en: 'Ink', price: 200, a: 0x5a5f8a, b: 0x191a33, fx: 'none' },
  { id: 'melon', ru: 'Арбуз', en: 'Watermelon', price: 800, a: 0x8fe36a, b: 0x1f8a3c, fx: 'melon' },
  { id: 'lava', ru: 'Лава', en: 'Lava', price: 800, a: 0xffd23c, b: 0xf0331a, fx: 'lava' },
  { id: 'toxic', ru: 'Токсин', en: 'Toxic', price: 800, a: 0xd8ff3c, b: 0x4a8f12, fx: 'toxic' },
  { id: 'ghost', ru: 'Призрак', en: 'Ghost', price: 800, a: 0xd8fff6, b: 0x5fd6c0, fx: 'ghost' },
  { id: 'frost', ru: 'Иней', en: 'Frost', price: 2500, a: 0xeafaff, b: 0x6fb8f0, fx: 'frost' },
  { id: 'galaxy', ru: 'Галактика', en: 'Galaxy', price: 2500, a: 0xa06bff, b: 0x1a1450, fx: 'galaxy' },
  { id: 'storm', ru: 'Гроза', en: 'Storm', price: 2500, a: 0x7d8cc4, b: 0x232a55, fx: 'storm' },
  { id: 'rainbow', ru: 'Радуга', en: 'Rainbow', price: 0, from: 'box', a: 0xff5d7a, b: 0x5d7aff, fx: 'rainbow' },
  { id: 'aurora', ru: 'Сияние', en: 'Aurora', price: 0, from: 'box', a: 0x7bffc4, b: 0x6a4bff, fx: 'aurora' },
  { id: 'gold', ru: 'Золото', en: 'Pure Gold', price: 0, from: 'box', a: 0xffec8a, b: 0xe09a12, fx: 'gold' },
  { id: 'void', ru: 'Чёрная дыра', en: 'Black Hole', price: 0, from: 'feat', a: 0x2b1b4a, b: 0x05030f, fx: 'void' },
  { id: 'pearl', ru: 'Жемчуг', en: 'Pearl', price: 0, from: 'box', a: 0xfff4fb, b: 0xd9b8ff, fx: 'pearl' },
  { id: 'neon', ru: 'Неон', en: 'Neon', price: 0, from: 'ref', a: 0xff5df0, b: 0x3a1a8f, fx: 'neon' },
  { id: 'tide', ru: 'Цунами', en: 'Tsunami', price: 0, from: 'rank', a: 0x9dfff2, b: 0x1450d8, fx: 'tide' },
];
export const HATS: Hat[] = [
  { id: '', ru: 'Без шапки', en: 'No hat', price: 0, w: 0, dy: 0 },
  { id: 'sprout', ru: 'Росток', en: 'Sprout', price: 200, w: 34, dy: 9 },
  { id: 'egg', ru: 'Яичница', en: 'Fried egg', price: 200, w: 48, dy: 1 },
  { id: 'cone', ru: 'Конус', en: 'Cone', price: 200, w: 36, dy: 13 },
  { id: 'party', ru: 'Колпак', en: 'Party hat', price: 200, w: 30, dy: 13 },
  { id: 'cap', ru: 'Кепка', en: 'Cap', price: 200, w: 50, dy: 4 },
  { id: 'horns', ru: 'Рожки', en: 'Horns', price: 800, w: 50, dy: 0 },
  { id: 'prop', ru: 'Вертолётик', en: 'Propeller', price: 800, w: 44, dy: 9 },
  { id: 'santa', ru: 'Дед Мороз', en: 'Santa', price: 800, w: 50, dy: 9 },
  { id: 'tree', ru: 'Ёлочка', en: 'Xmas tree', price: 800, w: 36, dy: 17 },
  { id: 'cat', ru: 'Ушки', en: 'Cat ears', price: 800, w: 52, dy: 1 },
  { id: 'top', ru: 'Цилиндр', en: 'Top hat', price: 800, w: 44, dy: 13 },
  { id: 'shroom', ru: 'Мухомор', en: 'Toadstool', price: 800, w: 54, dy: 6 },
  { id: 'phones', ru: 'Наушники', en: 'Headphones', price: 800, w: 64, dy: -14 },
  { id: 'chef', ru: 'Шеф', en: 'Chef', price: 800, w: 44, dy: 13 },
  { id: 'cowboy', ru: 'Ковбой', en: 'Cowboy', price: 800, w: 62, dy: 6 },
  { id: 'halo', ru: 'Нимб', en: 'Halo', price: 2500, w: 44, dy: 16 },
  { id: 'pirate', ru: 'Пират', en: 'Pirate', price: 2500, w: 62, dy: 7 },
  { id: 'viking', ru: 'Викинг', en: 'Viking', price: 2500, w: 62, dy: 7 },
  { id: 'wizard', ru: 'Волшебник', en: 'Wizard', price: 0, from: 'box', w: 54, dy: 15 },
  { id: 'crown', ru: 'Корона', en: 'Crown', price: 0, from: 'feat', w: 42, dy: 9 },
  { id: 'duck', ru: 'Уточка', en: 'Rubber duck', price: 0, from: 'box', w: 44, dy: 13 },
  { id: 'unicorn', ru: 'Единорог', en: 'Unicorn', price: 0, from: 'box', w: 36, dy: 15 },
  { id: 'hearts', ru: 'Сердечки', en: 'Hearts', price: 0, from: 'ref', w: 50, dy: 12 },
  { id: 'coral', ru: 'Коралл', en: 'Coral crown', price: 0, from: 'rank', w: 52, dy: 10 },
  { id: 'laurel1', ru: 'Лавры №1', en: 'Laurels #1', price: 0, from: 'league', w: 64, dy: 1 },
  { id: 'laurel2', ru: 'Лавры №2', en: 'Laurels #2', price: 0, from: 'league', w: 64, dy: 1 },
  { id: 'laurel3', ru: 'Лавры №3', en: 'Laurels #3', price: 0, from: 'league', w: 64, dy: 1 },
];
export const TRAILS: Trail[] = [
  { id: '', ru: 'Обычный', en: 'Plain', price: 0 },
  { id: 'bubble', ru: 'Пузыри', en: 'Bubbles', price: 200 },
  { id: 'leaf', ru: 'Листья', en: 'Leaves', price: 200 },
  { id: 'snow', ru: 'Снег', en: 'Snow', price: 800 },
  { id: 'star', ru: 'Звёзды', en: 'Stars', price: 800 },
  { id: 'heart', ru: 'Сердца', en: 'Hearts', price: 800 },
  { id: 'fire', ru: 'Огонь', en: 'Fire', price: 2500 },
  { id: 'bolt', ru: 'Молния', en: 'Lightning', price: 2500 },
  { id: 'rainbow', ru: 'Радуга', en: 'Rainbow', price: 0, from: 'box' },
  { id: 'gem', ru: 'Богач', en: 'Big money', price: 0, from: 'box' },
  { id: 'comet', ru: 'Комета', en: 'Comet', price: 0, from: 'box' },
];

export type Shelf = 'skin' | 'hat' | 'trail' | 'emo';
/** The price tells the rarity: common, rare, epic. Legendary things are never for sale. */
export const PRICES = [200, 800, 2500];
/** Reactions live in ui/emotes.ts; only their prices matter here. */
export const EMO_PRICES: Record<string, number> = {
  cool: 200, laugh: 200, scream: 200, clap: 200, sleep: 200, fire: 800, poop: 800, kiss: 800, cry: 800, clown: 800, boo: 800, chicken: 800, freeze: 800,
  rich: 2500, disco: 2500, bomb: 2500, ufo: 2500, punch: 2500, tornado: 2500, tomato: 2500, cat: 2500, rocket: 2500,
};

export type Rarity = 0 | 1 | 2 | 3;
export const RARITY = [
  { ru: 'Обычная', en: 'Common', c: '#8fe3f0' }, { ru: 'Редкая', en: 'Rare', c: '#4fa8ff' }, { ru: 'Эпическая', en: 'Epic', c: '#c77bff' }, { ru: 'Легендарная', en: 'Legendary', c: '#ffc93c' },
] as const;
export const rarityOf = (price: number, from?: From): Rarity => (from ? 3 : price <= PRICES[0] ? 0 : price <= PRICES[1] ? 1 : price <= PRICES[2] ? 2 : 3);

export interface Ware { shelf: Shelf; id: string; price: number; from?: From; rarity: Rarity }
export const keyOf = (shelf: Shelf, id: string) => `${shelf}:${id}`;
/** Everything with a price or a story, in one list. */
export const WARES: Ware[] = [
  ...([['skin', SKINS], ['hat', HATS], ['trail', TRAILS]] as const).flatMap(([shelf, list]) => list.filter((g) => g.price || g.from).map((g) => ({ shelf, id: g.id, price: g.price, from: g.from, rarity: rarityOf(g.price, g.from) }))),
  ...Object.entries(EMO_PRICES).map(([id, price]) => ({ shelf: 'emo' as const, id, price, rarity: rarityOf(price) })),
];
/** Legendary things that live in chests: the ones a player can hunt for. */
export const HUNTED: Ware[] = WARES.filter((w) => w.from === 'box');

/* ───────────── chests ───────────── */

export interface Box { art: string; ru: string; en: string; price: number; /** Drops inside, from and to. */ drops: [number, number]; /** Chance of a thing. */ item: number; /** Weights of the four rarities. */ odds: [number, number, number, number]; /** Luck it adds. */ luck: number }
export const BOXES: Box[] = [
  { art: 'chest', ru: 'Обычный', en: 'Wooden', price: 200, drops: [20, 60], item: 0.3, odds: [75, 20, 4, 1], luck: 1 },
  { art: 'box2', ru: 'Редкий', en: 'Rare', price: 700, drops: [50, 120], item: 0.7, odds: [35, 47, 15, 3], luck: 4 },
  { art: 'box3', ru: 'Легендарный', en: 'Legendary', price: 2500, drops: [150, 350], item: 1, odds: [0, 45, 45, 10], luck: 14 },
];
/** True chances of each rarity in one chest, in percent. The rest is a chest with drops only. */
export const chancesOf = (kind: number) => BOXES[kind].odds.map((o) => Math.round(o * BOXES[kind].item * 100) / 100) as [number, number, number, number];
/** This much luck makes the next legendary certain. */
export const LUCK = 100;
/** Drops instead of a thing, by rarity, when there is nothing left to give. */
export const REFUND = [50, 200, 625, 625];
/** Drops of the day: the first `size` count in full, then every `part`-th one. A full jar gives a chest of kind `box`. */
export const JAR = { size: 300, part: 5, box: 0 };
/** What `n` drops gathered in one day are worth: the jar in full, then every fifth. */
export const jarPay = (n: number) => (n <= JAR.size ? n : JAR.size + Math.floor((n - JAR.size) / JAR.part));
/** So many empty chests in a row and the next one surely has a thing. */
export const PITY = 3;

export interface Loot { drops: number; item: Ware | null; /** Luck after this chest. */ luck: number; /** The legendary came because the luck was full. */ sure: boolean; /** Part of the drops that replaced a thing. */ refund?: number }
/** Decides what is inside. `own` holds the keys of owned things, `dry` counts chests without a thing in a row, `hunt` is the key of the wanted legendary. */
export function roll(kind: number, own: string[], dry: number, rnd: () => number = Math.random, luck = 0, hunt = ''): Loot {
  const b = BOXES[kind], drops = Math.round(b.drops[0] + rnd() * (b.drops[1] - b.drops[0]));
  // Things for friends, ranks, the league and feats stay special: chests never give them away.
  const left = WARES.filter((w) => (!w.from || w.from === 'box') && !own.includes(keyOf(w.shelf, w.id))), best = left.filter((w) => w.rarity === 3);
  const now = best.length ? luck + b.luck : 0, sure = now >= LUCK, any = (list: Ware[]) => list[Math.floor(rnd() * list.length)];
  if (!sure && dry < PITY && rnd() >= b.item) return { drops, item: null, luck: now, sure };
  let r = rnd() * 100, want = 0;
  while (want < 3 && (r -= b.odds[want]) >= 0) want++;
  if (sure || (want === 3 && best.length)) return { drops, item: best.find((w) => keyOf(w.shelf, w.id) === hunt) ?? any(best), luck: 0, sure };
  // Everything of that rarity is owned: take the closest one, a better one first, but never a legendary.
  for (const k of [want, want + 1, want - 1, want + 2, want - 2, want - 3]) {
    const list = left.filter((w) => w.rarity === k && k < 3);
    if (list.length) return { drops, item: any(list), luck: now, sure };
  }
  return { drops: drops + REFUND[want], item: null, luck: now, sure, refund: REFUND[want] };
}

/** Three things with a discount, new every day. */
export function dealsOf(day: number, own: string[]): { ware: Ware; price: number; off: number }[] {
  const r = rng(day * 131 + 7), list = WARES.filter((w) => w.price && !own.includes(keyOf(w.shelf, w.id)));
  const out: { ware: Ware; price: number; off: number }[] = [];
  while (out.length < 3 && list.length) {
    const [ware] = list.splice(Math.floor(r() * list.length), 1);
    // Different shelves make a better shop window.
    if (list.length > 3 && out.some((d) => d.ware.shelf === ware.shelf)) continue;
    const off = [20, 30, 40][Math.floor(r() * 3)];
    out.push({ ware, off, price: Math.round((ware.price * (100 - off)) / 1000) * 10 });
  }
  return out;
}

/* ───────────── presents ───────────── */

/** Chest for each day of a streak. */
export const WEEK = [0, 0, 1, 0, 0, 1, 2];
export const REF = { drops: 200, box: 1, /** Friends needed for a special thing. */ steps: [{ n: 3, key: 'hat:hearts' }, { n: 7, key: 'skin:neon' }], welcome: 150 };
/** Chest for the icon of the game on the home screen. */
export const HOME_BOX = 1;
/** Prizes of the weekly league: first, second and third place. */
export const LEAGUE: { drops: number; box: number; key: string }[] = [{ drops: 1000, box: 2, key: 'hat:laurel1' }, { drops: 600, box: 2, key: 'hat:laurel2' }, { drops: 300, box: 1, key: 'hat:laurel3' }];
/** Reward for reaching a tier for the first time. */
export const RANK_GIFTS: { box: number; key?: string }[] = [{ box: -1 }, { box: 0 }, { box: 1 }, { box: 1 }, { box: 1, key: 'hat:coral' }, { box: 2 }, { box: 2, key: 'skin:tide' }];
