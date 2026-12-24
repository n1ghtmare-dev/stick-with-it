/** Everything that can be bought, won or earned, and what chests are made of. No DOM and no drawing here. */
import { rng } from '../core/math.ts';

export type Fx = 'none' | 'rainbow' | 'lava' | 'galaxy' | 'gold' | 'ghost' | 'melon' | 'toxic' | 'frost' | 'storm' | 'aurora' | 'void' | 'pearl' | 'neon' | 'tide';
/** Where a thing comes from when money cannot buy it. */
export type From = 'box' | 'ref' | 'rank' | 'league';
interface Good { id: string; ru: string; en: string; price: number; from?: From }
export interface Skin extends Good { a: number; b: number; fx: Fx }
export interface Hat extends Good { w: number; dy: number }
export type Trail = Good;

export const SKINS: Skin[] = [
  { id: 'drop', ru: 'Капля', en: 'Droplet', price: 0, a: 0x35dcff, b: 0x1178ff, fx: 'none' },
  { id: 'lime', ru: 'Лайм', en: 'Lime', price: 60, a: 0xc6f24e, b: 0x3fae3a, fx: 'none' },
  { id: 'peach', ru: 'Персик', en: 'Peach', price: 60, a: 0xffc38a, b: 0xff6a6a, fx: 'none' },
  { id: 'mint', ru: 'Мята', en: 'Mint', price: 90, a: 0xc4ffe6, b: 0x2cc09b, fx: 'none' },
  { id: 'grape', ru: 'Виноград', en: 'Grape', price: 120, a: 0xc79bff, b: 0x6a3be0, fx: 'none' },
  { id: 'bubble', ru: 'Жвачка', en: 'Bubblegum', price: 120, a: 0xffa6d8, b: 0xff4a9d, fx: 'none' },
  { id: 'cherry', ru: 'Вишня', en: 'Cherry', price: 160, a: 0xff6f7d, b: 0xa3103a, fx: 'none' },
  { id: 'honey', ru: 'Мёд', en: 'Honey', price: 160, a: 0xffd76a, b: 0xe07a10, fx: 'none' },
  { id: 'milk', ru: 'Молоко', en: 'Milk', price: 200, a: 0xffffff, b: 0xb9cbe6, fx: 'none' },
  { id: 'ink', ru: 'Клякса', en: 'Ink', price: 200, a: 0x5a5f8a, b: 0x191a33, fx: 'none' },
  { id: 'melon', ru: 'Арбуз', en: 'Watermelon', price: 350, a: 0x8fe36a, b: 0x1f8a3c, fx: 'melon' },
  { id: 'lava', ru: 'Лава', en: 'Lava', price: 400, a: 0xffd23c, b: 0xf0331a, fx: 'lava' },
  { id: 'toxic', ru: 'Токсин', en: 'Toxic', price: 450, a: 0xd8ff3c, b: 0x4a8f12, fx: 'toxic' },
  { id: 'ghost', ru: 'Призрак', en: 'Ghost', price: 500, a: 0xd8fff6, b: 0x5fd6c0, fx: 'ghost' },
  { id: 'frost', ru: 'Иней', en: 'Frost', price: 600, a: 0xeafaff, b: 0x6fb8f0, fx: 'frost' },
  { id: 'galaxy', ru: 'Галактика', en: 'Galaxy', price: 800, a: 0xa06bff, b: 0x1a1450, fx: 'galaxy' },
  { id: 'storm', ru: 'Гроза', en: 'Storm', price: 950, a: 0x7d8cc4, b: 0x232a55, fx: 'storm' },
  { id: 'rainbow', ru: 'Радуга', en: 'Rainbow', price: 1200, a: 0xff5d7a, b: 0x5d7aff, fx: 'rainbow' },
  { id: 'aurora', ru: 'Сияние', en: 'Aurora', price: 1600, a: 0x7bffc4, b: 0x6a4bff, fx: 'aurora' },
  { id: 'gold', ru: 'Золото', en: 'Pure Gold', price: 2000, a: 0xffec8a, b: 0xe09a12, fx: 'gold' },
  { id: 'void', ru: 'Чёрная дыра', en: 'Black Hole', price: 3000, a: 0x2b1b4a, b: 0x05030f, fx: 'void' },
  { id: 'pearl', ru: 'Жемчуг', en: 'Pearl', price: 0, from: 'box', a: 0xfff4fb, b: 0xd9b8ff, fx: 'pearl' },
  { id: 'neon', ru: 'Неон', en: 'Neon', price: 0, from: 'ref', a: 0xff5df0, b: 0x3a1a8f, fx: 'neon' },
  { id: 'tide', ru: 'Цунами', en: 'Tsunami', price: 0, from: 'rank', a: 0x9dfff2, b: 0x1450d8, fx: 'tide' },
];
export const HATS: Hat[] = [
  { id: '', ru: 'Без шапки', en: 'No hat', price: 0, w: 0, dy: 0 },
  { id: 'sprout', ru: 'Росток', en: 'Sprout', price: 80, w: 34, dy: 9 },
  { id: 'egg', ru: 'Яичница', en: 'Fried egg', price: 120, w: 48, dy: 1 },
  { id: 'cone', ru: 'Конус', en: 'Cone', price: 140, w: 36, dy: 13 },
  { id: 'party', ru: 'Колпак', en: 'Party hat', price: 150, w: 30, dy: 13 },
  { id: 'cap', ru: 'Кепка', en: 'Cap', price: 200, w: 50, dy: 4 },
  { id: 'horns', ru: 'Рожки', en: 'Horns', price: 250, w: 50, dy: 0 },
  { id: 'prop', ru: 'Вертолётик', en: 'Propeller', price: 280, w: 44, dy: 9 },
  { id: 'santa', ru: 'Дед Мороз', en: 'Santa', price: 300, w: 50, dy: 9 },
  { id: 'tree', ru: 'Ёлочка', en: 'Xmas tree', price: 350, w: 36, dy: 17 },
  { id: 'cat', ru: 'Ушки', en: 'Cat ears', price: 380, w: 52, dy: 1 },
  { id: 'top', ru: 'Цилиндр', en: 'Top hat', price: 400, w: 44, dy: 13 },
  { id: 'shroom', ru: 'Мухомор', en: 'Toadstool', price: 420, w: 54, dy: 6 },
  { id: 'phones', ru: 'Наушники', en: 'Headphones', price: 480, w: 64, dy: -14 },
  { id: 'chef', ru: 'Шеф', en: 'Chef', price: 500, w: 44, dy: 13 },
  { id: 'cowboy', ru: 'Ковбой', en: 'Cowboy', price: 550, w: 62, dy: 6 },
  { id: 'halo', ru: 'Нимб', en: 'Halo', price: 700, w: 44, dy: 16 },
  { id: 'pirate', ru: 'Пират', en: 'Pirate', price: 800, w: 62, dy: 7 },
  { id: 'viking', ru: 'Викинг', en: 'Viking', price: 900, w: 62, dy: 7 },
  { id: 'wizard', ru: 'Волшебник', en: 'Wizard', price: 1100, w: 54, dy: 15 },
  { id: 'crown', ru: 'Корона', en: 'Crown', price: 1500, w: 42, dy: 9 },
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
  { id: 'bubble', ru: 'Пузыри', en: 'Bubbles', price: 150 },
  { id: 'leaf', ru: 'Листья', en: 'Leaves', price: 200 },
  { id: 'snow', ru: 'Снег', en: 'Snow', price: 250 },
  { id: 'star', ru: 'Звёзды', en: 'Stars', price: 300 },
  { id: 'heart', ru: 'Сердца', en: 'Hearts', price: 380 },
  { id: 'fire', ru: 'Огонь', en: 'Fire', price: 600 },
  { id: 'bolt', ru: 'Молния', en: 'Lightning', price: 900 },
  { id: 'rainbow', ru: 'Радуга', en: 'Rainbow', price: 1400 },
  { id: 'gem', ru: 'Богач', en: 'Big money', price: 2200 },
  { id: 'comet', ru: 'Комета', en: 'Comet', price: 0, from: 'box' },
];

export type Shelf = 'skin' | 'hat' | 'trail' | 'emo';
/** Reactions live in ui/emotes.ts; only their prices matter here. */
export const EMO_PRICES: Record<string, number> = {
  cool: 250, laugh: 250, scream: 250, clap: 250, fire: 300, poop: 400, kiss: 400, cry: 450, clown: 450, boo: 450, chicken: 500, rich: 700, sleep: 350, disco: 700, bomb: 600,
  freeze: 500, ufo: 900, punch: 600, tornado: 700, tomato: 600, cat: 1000, rocket: 1000,
};

export type Rarity = 0 | 1 | 2 | 3;
export const RARITY = [
  { ru: 'Обычная', en: 'Common', c: '#8fe3f0' }, { ru: 'Редкая', en: 'Rare', c: '#4fa8ff' }, { ru: 'Эпическая', en: 'Epic', c: '#c77bff' }, { ru: 'Легендарная', en: 'Legendary', c: '#ffc93c' },
] as const;
export const rarityOf = (price: number, from?: From): Rarity => (from ? 3 : price <= 200 ? 0 : price <= 450 ? 1 : price <= 1000 ? 2 : 3);

export interface Ware { shelf: Shelf; id: string; price: number; from?: From; rarity: Rarity }
export const keyOf = (shelf: Shelf, id: string) => `${shelf}:${id}`;
/** Everything with a price or a story, in one list. */
export const WARES: Ware[] = [
  ...([['skin', SKINS], ['hat', HATS], ['trail', TRAILS]] as const).flatMap(([shelf, list]) => list.filter((g) => g.price || g.from).map((g) => ({ shelf, id: g.id, price: g.price, from: g.from, rarity: rarityOf(g.price, g.from) }))),
  ...Object.entries(EMO_PRICES).map(([id, price]) => ({ shelf: 'emo' as const, id, price, rarity: rarityOf(price) })),
];

/* ───────────── chests ───────────── */

export interface Box { art: string; ru: string; en: string; price: number; /** Drops inside, from and to. */ drops: [number, number]; /** Chance of a thing. */ item: number; /** Weights of the four rarities. */ odds: [number, number, number, number] }
export const BOXES: Box[] = [
  { art: 'chest', ru: 'Обычный', en: 'Wooden', price: 120, drops: [25, 75], item: 0.35, odds: [70, 25, 5, 0] },
  { art: 'box2', ru: 'Редкий', en: 'Rare', price: 400, drops: [80, 180], item: 0.7, odds: [30, 45, 20, 5] },
  { art: 'box3', ru: 'Легендарный', en: 'Legendary', price: 1200, drops: [200, 450], item: 1, odds: [0, 30, 45, 25] },
];
/** So many empty chests in a row and the next one surely has a thing. */
export const PITY = 3;

export interface Loot { drops: number; item: Ware | null }
/** Decides what is inside. `own` holds the keys of owned things, `dry` counts chests without a thing in a row. */
export function roll(kind: number, own: string[], dry: number, rnd: () => number = Math.random): Loot {
  const b = BOXES[kind], drops = Math.round(b.drops[0] + rnd() * (b.drops[1] - b.drops[0]));
  if (dry < PITY && rnd() >= b.item) return { drops, item: null };
  // Things for friends, ranks and the league stay special: chests never give them away.
  const left = WARES.filter((w) => (!w.from || w.from === 'box') && !own.includes(keyOf(w.shelf, w.id)));
  let r = rnd() * 100, want = 0;
  while (want < 3 && (r -= b.odds[want]) >= 0) want++;
  // Everything of that rarity is owned: take the closest one, a better one first.
  for (const k of [want, want + 1, want - 1, want + 2, want - 2, want + 3, want - 3]) {
    const list = left.filter((w) => w.rarity === k);
    if (list.length) return { drops, item: list[Math.floor(rnd() * list.length)] };
  }
  return { drops: drops + Math.round(b.price * 0.6), item: null };
}

/** Three things with a discount, new every day. */
export function dealsOf(day: number, own: string[]): { ware: Ware; price: number; off: number }[] {
  const r = rng(day * 131 + 7), list = WARES.filter((w) => w.price >= 120 && !own.includes(keyOf(w.shelf, w.id)));
  const out: { ware: Ware; price: number; off: number }[] = [];
  while (out.length < 3 && list.length) {
    const [ware] = list.splice(Math.floor(r() * list.length), 1);
    // Different shelves make a better shop window.
    if (list.length > 3 && out.some((d) => d.ware.shelf === ware.shelf)) continue;
    const off = [30, 40, 50][Math.floor(r() * 3)];
    out.push({ ware, off, price: Math.round((ware.price * (100 - off)) / 1000) * 10 });
  }
  return out;
}

/* ───────────── presents ───────────── */

/** Chest for each day of a streak. */
export const WEEK = [0, 0, 1, 0, 0, 1, 2];
export const REF = { drops: 200, box: 1, /** Friends needed for a special thing. */ steps: [{ n: 3, key: 'hat:hearts' }, { n: 7, key: 'skin:neon' }], welcome: 150 };
/** Prizes of the weekly league: first, second and third place. */
export const LEAGUE: { drops: number; box: number; key: string }[] = [{ drops: 1000, box: 2, key: 'hat:laurel1' }, { drops: 600, box: 2, key: 'hat:laurel2' }, { drops: 300, box: 1, key: 'hat:laurel3' }];
/** Reward for reaching a tier for the first time. */
export const RANK_GIFTS: { box: number; key?: string }[] = [{ box: -1 }, { box: 0 }, { box: 1 }, { box: 1 }, { box: 1, key: 'hat:coral' }, { box: 2 }, { box: 2, key: 'skin:tide' }];
