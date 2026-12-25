/** Player progress: localStorage first, mirrored to Telegram CloudStorage and merged between devices. */
import { cloudLoad, cloudSave } from '../platform/telegram.ts';
import { BOXES, HOME_BOX, HUNTED, JAR, LEAGUE, RANK_GIFTS, REF, WEEK, jarPay, keyOf, roll } from './goods.ts';
import type { Loot, Shelf } from './goods.ts';
import { LEVELS, PER_WORLD } from './levels.ts';
import { PARS } from './pars.ts';
import { TIERS, rankOf } from '../net/rank.ts';
import type { Look, Refs, Won } from '../net/protocol.ts';

export interface Save {
  v: 1; ts: number;
  /** Per level: [star bits (1 finish, 2 all gems, 4 par), best launches, best time ms]. */
  lv: [number, number, number][];
  drops: number; own: string[]; skin: string; hat: string;
  set: { snd: boolean; mus: boolean; vib: boolean; inv: boolean; /** A friend's blob climbs along in a challenge. */ ghost: boolean; lang: '' | 'ru' | 'en' };
  climb: number; daily: [day: number, best: number];
  free: { x: number; y: number; cr: string[] };
  ach: string[]; gift: [day: number, streak: number];
  stat: { launch: number; deaths: number; gems: number; duel?: number };
  /** Worn trail and the reaction that is always at hand. */
  trail: string; emo: string;
  /** Unopened chests by kind, chests without a thing in a row, one-time presents already received. */
  box: [number, number, number]; dry: number; got: string[];
  /** Shop window of the day: [day, owned things when the day began]. */
  deal: [day: number, own: string[]];
  /** Cups of random duels as the server last told, and the highest step already celebrated. */
  cups: number; peak: number;
  /** Luck gathered by chests, the legendary the player hunts for, and what the jar of the day has swallowed. */
  luck: number; hunt: string; jar: [day: number, raw: number];
  /** Day of the last chest for duels: one a day at most. */
  duelBox: number;
  /** Has launched in mid-air at least once: the lesson is over. */
  air: boolean;
  /** Icon on the home screen: 0 not offered yet, 1 offered, 2 the player went to add it. */
  home: 0 | 1 | 2;
}
const KEY = 'stick-with-it';
const fresh = (): Save => ({
  v: 1, ts: 0, lv: [], drops: 0, own: ['drop', ''], skin: 'drop', hat: '',
  set: { snd: true, mus: true, vib: true, inv: false, ghost: true, lang: '' }, climb: 0, daily: [0, 0],
  free: { x: 0, y: 0, cr: [] }, ach: [], gift: [0, 0], stat: { launch: 0, deaths: 0, gems: 0 },
  trail: '', emo: '', box: [0, 0, 0], dry: 0, got: [], deal: [0, []], cups: 0, peak: 0, luck: 0, hunt: '', jar: [0, 0], duelBox: 0, air: false, home: 0,
});

/** Fills in whatever an older version of the game has not saved yet, settings included. */
export function parse(s: string | null): Save | null {
  if (!s) return null;
  try { const d = JSON.parse(s); const f = fresh(); return d?.v === 1 ? { ...f, ...d, set: { ...f.set, ...d.set } } : null; } catch { return null; }
}
/** Progress only ever grows: unlocks are united, spendable drops, chests and the jar that paid them come from the newer save. */
export function merge(a: Save, b: Save): Save {
  const [n, o] = a.ts >= b.ts ? [a, b] : [b, a];
  const least = (x: number, y: number) => (x && y ? Math.min(x, y) : x || y);
  const lv: Save['lv'] = [];
  for (let i = 0; i < Math.max(n.lv.length, o.lv.length); i++) {
    const p = n.lv[i] ?? [0, 0, 0], q = o.lv[i] ?? [0, 0, 0];
    lv.push([p[0] | q[0], least(p[1], q[1]), least(p[2], q[2])]);
  }
  const uni = (x: string[], y: string[]) => [...new Set([...x, ...y])], own = uni(n.own, o.own);
  return {
    ...n, lv, own, hunt: own.includes(n.hunt) ? '' : n.hunt, ach: uni(n.ach, o.ach), got: uni(n.got, o.got), peak: Math.max(n.peak, o.peak), air: n.air || o.air, home: n.home > o.home ? n.home : o.home, climb: Math.max(n.climb, o.climb),
    daily: n.daily[0] === o.daily[0] ? [n.daily[0], Math.max(n.daily[1], o.daily[1])] : n.daily[0] > o.daily[0] ? n.daily : o.daily,
    gift: n.gift[0] >= o.gift[0] ? n.gift : o.gift, free: { ...n.free, cr: uni(n.free.cr, o.free.cr) },
    stat: { launch: Math.max(n.stat.launch, o.stat.launch), deaths: Math.max(n.stat.deaths, o.stat.deaths), gems: Math.max(n.stat.gems, o.stat.gems), duel: Math.max(n.stat.duel ?? 0, o.stat.duel ?? 0) },
  };
}

export let save: Save = fresh();
const SEEN = 'stick-seen';
/** The game has been opened before this launch: this is at least the second visit. */
export let returning = false;
let cloudTimer = 0, frozen = false;

export async function loadSave() {
  try { save = parse(localStorage.getItem(KEY)) ?? save; } catch { /* storage blocked */ }
  const c = parse(await cloudLoad());
  if (c) save = merge(save, c);
  returning = save.ts > 0;
  // Whoever left before anything was worth saving has been here too.
  try { returning ||= !!localStorage.getItem(SEEN); localStorage.setItem(SEEN, '1'); } catch { /* storage blocked */ }
}
/** Clears the device; later saves of this session are ignored. */
export function wipe() {
  frozen = true;
  clearTimeout(cloudTimer);
  try { for (const k of [KEY, HELD, SEEN, 'stick-guest', 'stick-write']) localStorage.removeItem(k); sessionStorage.clear(); } catch { /* storage blocked */ }
}
export function persist() {
  if (frozen) return;
  save.ts = Date.now();
  const s = JSON.stringify(save);
  try { localStorage.setItem(KEY, s); } catch { /* storage blocked */ }
  clearTimeout(cloudTimer);
  cloudTimer = window.setTimeout(() => cloudSave(s), 1500);
}

/** A climb that has been left: goes on from the same place later. Lives on this phone only. */
export interface Held { /** The run so far. */ t: string; m: number; gems: number; /** Day of the daily route, 0 for a free climb. */ day: number; /** The blob has popped, only the result has not been counted yet. */ over?: boolean }
const HELD = 'stick-runs';
function heldAll(): Partial<Record<'c' | 'd', Held>> {
  try {
    const d = JSON.parse(localStorage.getItem(HELD) ?? '{}'), ok = (h: Held | undefined) => (h && typeof h.t === 'string' && [h.m, h.gems, h.day].every((n) => Number.isInteger(n) && n >= 0) ? h : undefined);
    return { c: ok(d?.c), d: ok(d?.d) };
  } catch { return {}; }
}
/** The free climb and the daily route are kept apart. */
export const heldRun = (daily: boolean): Held | null => heldAll()[daily ? 'd' : 'c'] ?? null;
export function holdRun(daily: boolean, h: Held | null) {
  if (frozen) return;
  try { localStorage.setItem(HELD, JSON.stringify({ ...heldAll(), [daily ? 'd' : 'c']: h ?? undefined })); } catch { /* storage blocked */ }
}

/** What the owner's statistics know about a player: finished levels as bits, stars, drops, jumps, pops. */
export const progress = () => [save.lv.reduce((m, l, i) => m | ((l[0] & 1) << i), 0), totalStars(), save.drops, save.stat.launch, save.stat.deaths];

export const today = () => { const d = new Date(); return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000); };
export const bits = (m: number) => (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1);
export const starsOf = (i: number) => bits(save.lv[i]?.[0] ?? 0);
export const totalStars = () => LEVELS.reduce((s, _, i) => s + starsOf(i), 0);
export const unlocked = (i: number) => i === 0 || !!save.lv[i - 1];
/** The level of the fireflies teaches the mid-air launch by itself. */
const AIR_LEVEL = 10;
/** Time to tell about the mid-air launch? After the first launch of a run and for a few more, until the player has done it once. */
export const airLesson = (s: Save, launches: number) => !s.air && !s.lv[AIR_LEVEL]?.[0] && launches > 0 && launches <= 6;
/** The solver plays frame-perfect, humans get a little slack. */
export const parOf = (i: number) => PARS[i] + 1 + Math.floor(PARS[i] / 3);

const jarRaw = () => (save.jar[0] === today() ? save.jar[1] : 0);
/** Drops in the jar of the day, 0..size. */
export const jarOf = () => Math.min(jarRaw(), JAR.size);
/** Pays for endless work (climbs, the daily route, duels, the open world, repeated finishes) through the jar. `full` comes once a day, its chest is in the pocket already. The caller saves. */
export function earn(n: number): { paid: number; full: Present | null } {
  const was = jarRaw(), raw = was + n, paid = jarPay(raw) - jarPay(was);
  save.jar = [today(), raw]; save.drops += paid;
  if (was >= JAR.size || raw < JAR.size) return { paid, full: null };
  save.box[JAR.box]++;
  return { paid, full: { ru: 'Копилка дня полна', en: 'The jar of the day is full', drops: 0, box: JAR.box } };
}

export function finishLevel(i: number, mask: number, launches: number, ms: number) {
  const old = save.lv[i] ?? [0, 0, 0], gained = mask & ~old[0];
  let first = 0;
  if (gained & 1) first += 15;
  if (gained & 2) first += 15;
  if (gained & 4) first += 20;
  while (save.lv.length < i) save.lv.push([0, 0, 0]);
  const record = !!old[2] && ms < old[2];
  save.lv[i] = [old[0] | mask, old[1] ? Math.min(old[1], launches) : launches, old[2] ? Math.min(old[2], ms) : ms];
  save.drops += first;
  const { paid, full } = earn(3);
  persist();
  return { reward: first + paid, gained, record, full };
}

export interface Ach { id: string; ru: string; en: string; dru: string; den: string; prize: number; ok: () => boolean; /** A thing for the feat, as shelf:id. */ key?: string }
export const ACHS: Ach[] = [
  { id: 'first', ru: 'Прилип!', en: 'Stuck!', dru: 'Пройди первый уровень', den: 'Finish the first level', prize: 20, ok: () => starsOf(0) > 0 },
  { id: 'w1', ru: 'Дитя каньона', en: 'Canyon Kid', dru: 'Пройди весь каньон', den: 'Finish the canyon', prize: 50, ok: () => !!save.lv[5]?.[0] },
  { id: 'w3', ru: 'Ледокол', en: 'Icebreaker', dru: 'Пройди весь ледник', den: 'Finish the glacier', prize: 100, ok: () => !!save.lv[17]?.[0] },
  { id: 'w5', ru: 'До конца', en: 'Stuck With It', dru: 'Пройди все 30 уровней', den: 'Finish all 30 levels', prize: 300, ok: () => !!save.lv[29]?.[0] },
  { id: 's30', ru: 'Звездочёт', en: 'Stargazer', dru: 'Собери 30 звёзд', den: 'Collect 30 stars', prize: 100, ok: () => totalStars() >= 30 },
  { id: 's90', ru: 'Идеальная липкость', en: 'Perfectly Sticky', dru: 'Собери все 90 звёзд', den: 'Collect all 90 stars', prize: 1000, ok: () => totalStars() >= 90, key: 'hat:crown' },
  { id: 'c100', ru: 'Сотня', en: 'Hundred', dru: 'Поднимись на 100 м', den: 'Climb 100 m', prize: 40, ok: () => save.climb >= 100 },
  { id: 'c300', ru: 'Выше облаков', en: 'Above the Clouds', dru: 'Поднимись на 300 м', den: 'Climb 300 m', prize: 150, ok: () => save.climb >= 300 },
  { id: 'c1000', ru: 'Стратосфера', en: 'Stratosphere', dru: 'Поднимись на 1000 м', den: 'Climb 1000 m', prize: 600, ok: () => save.climb >= 1000, key: 'skin:void' },
  { id: 'f1', ru: 'Первый кристалл', en: 'First Crystal', dru: 'Найди кристалл в свободном мире', den: 'Find a crystal in the free world', prize: 40, ok: () => save.free.cr.length >= 1 },
  { id: 'f10', ru: 'Геолог', en: 'Geologist', dru: 'Найди 10 кристаллов', den: 'Find 10 crystals', prize: 250, ok: () => save.free.cr.length >= 10 },
  { id: 'f30', ru: 'Картограф', en: 'Cartographer', dru: 'Найди 30 кристаллов', den: 'Find 30 crystals', prize: 800, ok: () => save.free.cr.length >= 30 },
  { id: 'v1', ru: 'Дуэлянт', en: 'Duelist', dru: 'Победи друга в дуэли', den: 'Win a duel against a friend', prize: 50, ok: () => (save.stat.duel ?? 0) >= 1 },
  { id: 'v10', ru: 'Гроза друзей', en: 'Friend Crusher', dru: 'Выиграй 10 дуэлей', den: 'Win 10 duels', prize: 300, ok: () => (save.stat.duel ?? 0) >= 10 },
  { id: 'd50', ru: 'Держись, друг', en: 'Hang in There', dru: 'Лопни 50 раз', den: 'Pop 50 times', prize: 50, ok: () => save.stat.deaths >= 50 },
  { id: 'l1000', ru: 'Пинг-понг', en: 'Ping-Pong', dru: 'Прыгни 1000 раз', den: 'Launch 1000 times', prize: 150, ok: () => save.stat.launch >= 1000 },
];
/** Returns freshly unlocked achievements and pays their prizes. */
export function checkAchievements(): Ach[] {
  const got = ACHS.filter((a) => !save.ach.includes(a.id) && a.ok());
  for (const a of got) { save.ach.push(a.id); save.drops += a.prize; }
  if (got.length) persist();
  return got;
}

/* ───────────── chests and presents ───────────── */

export const owns = (shelf: Shelf, id: string, price = 1) => price === 0 && !id ? true : save.own.includes(keyOf(shelf, id)) || (shelf === 'skin' && id === 'drop');
export const boxes = () => save.box[0] + save.box[1] + save.box[2];
/** Opens one chest from the pocket. The result is saved at once: closing the game in the middle loses nothing. */
export function openBox(kind: number): Loot | null {
  if (save.box[kind] < 1) return null;
  save.box[kind]--;
  const loot = roll(kind, save.own, save.dry, Math.random, save.luck, save.hunt);
  save.drops += loot.drops;
  if (loot.item) save.own.push(keyOf(loot.item.shelf, loot.item.id));
  // Drops in place of a thing are a find too.
  save.dry = loot.item || loot.refund ? 0 : save.dry + 1; save.luck = loot.luck;
  if (save.own.includes(save.hunt)) save.hunt = '';
  persist();
  return loot;
}
export function buyBox(kind: number): boolean {
  if (save.drops < BOXES[kind].price) return false;
  save.drops -= BOXES[kind].price; save.box[kind]++;
  persist();
  return true;
}

/** Sets the legendary to hunt for; an empty, unknown or owned key takes the target off. */
export function setHunt(key: string) {
  save.hunt = HUNTED.some((w) => keyOf(w.shelf, w.id) === key) && !save.own.includes(key) ? key : '';
  persist();
}

export interface Present { ru: string; en: string; drops: number; box: number; /** Things, as shelf:id. */ key?: string }
/** Gives a one-time present; null when it has been given before. */
function once(id: string, p: Present): Present | null {
  if (save.got.includes(id)) return null;
  save.got.push(id);
  save.drops += p.drops;
  if (p.box >= 0) save.box[p.box]++;
  if (p.key && !save.own.includes(p.key)) save.own.push(p.key);
  return p;
}
/** Chests for progress: a finished world, every 15 stars, every third duel won but only one a day. Things for feats, also for those who did them long ago. */
export function progressGifts(): Present[] {
  const out: (Present | null)[] = [], stars = totalStars(), duels = Math.floor((save.stat.duel ?? 0) / 3);
  let spent = false;
  for (let w = 0; w * PER_WORLD < LEVELS.length; w++) if (Array.from({ length: PER_WORLD }, (_, i) => save.lv[w * PER_WORLD + i]?.[0]).every(Boolean)) out.push(once(`w${w}`, { ru: 'Мир пройден', en: 'World finished', drops: 0, box: 1 }));
  for (let s = 15; s <= stars; s += 15) out.push(once(`s${s}`, { ru: `${s} звёзд`, en: `${s} stars`, drops: 0, box: s % 45 ? 0 : 2 }));
  // The other threes of the day are spent, not put off: a friend who loses on purpose must not fill weeks ahead.
  for (let d = 1; d <= duels; d++) {
    const paid = save.duelBox === today(), p = once(`d${d}`, { ru: `Побед в дуэлях: ${d * 3}`, en: `${d * 3} duels won`, drops: 0, box: paid ? -1 : 0 });
    if (p) { spent = true; if (!paid) { save.duelBox = today(); out.push(p); } }
  }
  for (const a of ACHS) if (a.key && save.ach.includes(a.id)) {
    const had = save.own.includes(a.key), p = once(`a:${a.id}`, { ru: `Подвиг: ${a.ru}`, en: `Feat: ${a.en}`, drops: 0, box: -1, key: a.key });
    if (!had) out.push(p);
  }
  const got = out.filter((p) => p !== null);
  if (got.length || spent) persist();
  return got;
}
/** A present for friends that waits until the player comes and takes it. */
export interface Claim extends Present { id: string; kind: 'friend' | 'step' | 'welcome' | 'league' | 'home'; name: string; look: Look }
const PLAIN: Look = ['drop', '', ''];
/** Everything not taken yet: for coming by a friend's link, for each friend who plays, for several friends. */
export function refClaims(r: Refs): Claim[] {
  const out: Claim[] = [], n = refCount(r);
  if (r.by) out.push({ id: 'in', kind: 'welcome', name: r.by, look: r.byLook ?? PLAIN, ru: 'Подарок от друга', en: 'A present from a friend', drops: REF.welcome, box: REF.box });
  for (const f of r.list) if (f.ok) out.push({ id: 'r:' + f.k, kind: 'friend', name: f.name, look: f.look ?? PLAIN, ru: 'Подарок за друга', en: 'A present for your friend', drops: REF.drops, box: REF.box });
  for (const s of REF.steps) if (n >= s.n) out.push({ id: `rs${s.n}`, kind: 'step', name: '', look: PLAIN, ru: `Друзей в игре: ${s.n}`, en: `Friends in the game: ${s.n}`, drops: 0, box: -1, key: s.key });
  return out.filter((c) => !save.got.includes(c.id));
}
/** Prizes of the weekly league not taken yet. */
export const leagueClaims = (won: Won[]): Claim[] => won.filter((q) => LEAGUE[q.n - 1] && !save.got.includes('lg' + q.w)).map((q) => ({ id: 'lg' + q.w, kind: 'league', name: '', look: PLAIN, ru: `${q.n} место в лиге недели`, en: `${['1st', '2nd', '3rd'][q.n - 1]} place in the weekly league`, ...LEAGUE[q.n - 1] }));
/** The chest for the icon on the home screen. */
export const HOME: Claim = { id: 'home', kind: 'home', name: '', look: PLAIN, ru: 'Игра на главном экране', en: 'The game is on the home screen', drops: 0, box: HOME_BOX };
/** What to do about the icon now: give the chest, offer the icon (once, from the second visit on) or nothing. `status` is the answer of the phone, see homeStatus. */
export function homeStep(s: Save, status: string, again: boolean): 'gift' | 'offer' | '' {
  if (s.got.includes(HOME.id)) return '';
  if (status === 'added' || (status === 'unknown' && s.home === 2)) return 'gift';
  return again && !s.home && status ? 'offer' : '';
}
export function setHome(n: 1 | 2) { if (save.home < n) { save.home = n; persist(); } }
/** Hands the present over. Saved before any animation, so closing the game loses nothing. */
export function takeClaim(c: Claim): boolean {
  const ok = !!once(c.id, c);
  if (ok) persist();
  return ok;
}
/** Friends who have started to play, including those who have deleted themselves since. */
export const refCount = (r: Refs) => new Set([...save.got.filter((g) => g.startsWith('r:')), ...r.list.filter((f) => f.ok).map((f) => 'r:' + f.k)]).size;
/** Presents for every tier reached so far. */
export function rankGifts(peak: number): Present[] {
  const out: (Present | null)[] = [];
  for (let t = 1; t <= rankOf(peak).tier; t++) out.push(once(`k${t}`, { ru: `Новый ранг: ${TIERS[t].ru}`, en: `New rank: ${TIERS[t].en}`, drops: 0, ...RANK_GIFTS[t] }));
  const got = out.filter((p) => p !== null);
  save.peak = Math.max(save.peak, peak);
  if (got.length) persist();
  return got;
}

/** Day of the streak that is waiting or has just been taken, 1..7. */
export const streakDay = () => { const d = today(); return save.gift[0] === d ? save.gift[1] : save.gift[0] === d - 1 ? (save.gift[1] % 7) + 1 : 1; };
export const giftReady = () => save.gift[0] !== today();
/** Puts the chest of the day into the pocket and returns its kind. */
export function takeGift(): number {
  const n = streakDay(), kind = WEEK[n - 1];
  save.gift = [today(), n]; save.box[kind]++;
  persist();
  return kind;
}
