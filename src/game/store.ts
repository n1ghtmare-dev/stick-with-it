/** Player progress: localStorage first, mirrored to Telegram CloudStorage and merged between devices. */
import { cloudLoad, cloudSave } from '../platform/telegram.ts';
import { LEVELS } from './levels.ts';
import { PARS } from './pars.ts';

export interface Save {
  v: 1; ts: number;
  /** Per level: [star bits (1 finish, 2 all gems, 4 par), best launches, best time ms]. */
  lv: [number, number, number][];
  drops: number; own: string[]; skin: string; hat: string;
  set: { snd: boolean; mus: boolean; vib: boolean; inv: boolean; lang: '' | 'ru' | 'en' };
  climb: number; daily: [day: number, best: number];
  free: { x: number; y: number; cr: string[] };
  ach: string[]; gift: [day: number, streak: number];
  stat: { launch: number; deaths: number; gems: number; duel?: number };
}
const KEY = 'stick-with-it';
const fresh = (): Save => ({
  v: 1, ts: 0, lv: [], drops: 0, own: ['drop', ''], skin: 'drop', hat: '',
  set: { snd: true, mus: true, vib: true, inv: false, lang: '' }, climb: 0, daily: [0, 0],
  free: { x: 0, y: 0, cr: [] }, ach: [], gift: [0, 0], stat: { launch: 0, deaths: 0, gems: 0 },
});

function parse(s: string | null): Save | null {
  if (!s) return null;
  try { const d = JSON.parse(s); return d?.v === 1 ? { ...fresh(), ...d } : null; } catch { return null; }
}
/** Progress only ever grows: unlocks are united, spendable drops come from the newer save. */
export function merge(a: Save, b: Save): Save {
  const [n, o] = a.ts >= b.ts ? [a, b] : [b, a];
  const least = (x: number, y: number) => (x && y ? Math.min(x, y) : x || y);
  const lv: Save['lv'] = [];
  for (let i = 0; i < Math.max(n.lv.length, o.lv.length); i++) {
    const p = n.lv[i] ?? [0, 0, 0], q = o.lv[i] ?? [0, 0, 0];
    lv.push([p[0] | q[0], least(p[1], q[1]), least(p[2], q[2])]);
  }
  const uni = (x: string[], y: string[]) => [...new Set([...x, ...y])];
  return {
    ...n, lv, own: uni(n.own, o.own), ach: uni(n.ach, o.ach), climb: Math.max(n.climb, o.climb),
    daily: n.daily[0] === o.daily[0] ? [n.daily[0], Math.max(n.daily[1], o.daily[1])] : n.daily[0] > o.daily[0] ? n.daily : o.daily,
    gift: n.gift[0] >= o.gift[0] ? n.gift : o.gift, free: { ...n.free, cr: uni(n.free.cr, o.free.cr) },
    stat: { launch: Math.max(n.stat.launch, o.stat.launch), deaths: Math.max(n.stat.deaths, o.stat.deaths), gems: Math.max(n.stat.gems, o.stat.gems), duel: Math.max(n.stat.duel ?? 0, o.stat.duel ?? 0) },
  };
}

export let save: Save = fresh();
let cloudTimer = 0, frozen = false;

export async function loadSave() {
  try { save = parse(localStorage.getItem(KEY)) ?? save; } catch { /* storage blocked */ }
  const c = parse(await cloudLoad());
  if (c) save = merge(save, c);
}
/** Clears the device; later saves of this session are ignored. */
export function wipe() {
  frozen = true;
  clearTimeout(cloudTimer);
  try { for (const k of [KEY, 'stick-guest', 'stick-write']) localStorage.removeItem(k); sessionStorage.clear(); } catch { /* storage blocked */ }
}
export function persist() {
  if (frozen) return;
  save.ts = Date.now();
  const s = JSON.stringify(save);
  try { localStorage.setItem(KEY, s); } catch { /* storage blocked */ }
  clearTimeout(cloudTimer);
  cloudTimer = window.setTimeout(() => cloudSave(s), 1500);
}

/** What the owner's statistics know about a player: finished levels as bits, stars, drops, jumps, pops. */
export const progress = () => [save.lv.reduce((m, l, i) => m | ((l[0] & 1) << i), 0), totalStars(), save.drops, save.stat.launch, save.stat.deaths];

export const today = () => { const d = new Date(); return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000); };
export const bits = (m: number) => (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1);
export const starsOf = (i: number) => bits(save.lv[i]?.[0] ?? 0);
export const totalStars = () => LEVELS.reduce((s, _, i) => s + starsOf(i), 0);
export const unlocked = (i: number) => i === 0 || !!save.lv[i - 1];
/** The solver plays frame-perfect, humans get a little slack. */
export const parOf = (i: number) => PARS[i] + 1 + Math.floor(PARS[i] / 3);

export function finishLevel(i: number, mask: number, launches: number, ms: number) {
  const old = save.lv[i] ?? [0, 0, 0], gained = mask & ~old[0];
  let reward = 3;
  if (gained & 1) reward += 15;
  if (gained & 2) reward += 15;
  if (gained & 4) reward += 20;
  while (save.lv.length < i) save.lv.push([0, 0, 0]);
  const record = !!old[2] && ms < old[2];
  save.lv[i] = [old[0] | mask, old[1] ? Math.min(old[1], launches) : launches, old[2] ? Math.min(old[2], ms) : ms];
  save.drops += reward;
  persist();
  return { reward, gained, record };
}

export interface Ach { id: string; ru: string; en: string; dru: string; den: string; prize: number; ok: () => boolean }
export const ACHS: Ach[] = [
  { id: 'first', ru: 'Прилип!', en: 'Stuck!', dru: 'Пройди первый уровень', den: 'Finish the first level', prize: 20, ok: () => starsOf(0) > 0 },
  { id: 'w1', ru: 'Дитя каньона', en: 'Canyon Kid', dru: 'Пройди весь каньон', den: 'Finish the canyon', prize: 50, ok: () => !!save.lv[5]?.[0] },
  { id: 'w3', ru: 'Ледокол', en: 'Icebreaker', dru: 'Пройди весь ледник', den: 'Finish the glacier', prize: 100, ok: () => !!save.lv[17]?.[0] },
  { id: 'w5', ru: 'До конца', en: 'Stuck With It', dru: 'Пройди все 30 уровней', den: 'Finish all 30 levels', prize: 300, ok: () => !!save.lv[29]?.[0] },
  { id: 's30', ru: 'Звездочёт', en: 'Stargazer', dru: 'Собери 30 звёзд', den: 'Collect 30 stars', prize: 100, ok: () => totalStars() >= 30 },
  { id: 's90', ru: 'Идеальная липкость', en: 'Perfectly Sticky', dru: 'Собери все 90 звёзд', den: 'Collect all 90 stars', prize: 1000, ok: () => totalStars() >= 90 },
  { id: 'c100', ru: 'Сотня', en: 'Hundred', dru: 'Поднимись на 100 м', den: 'Climb 100 m', prize: 40, ok: () => save.climb >= 100 },
  { id: 'c300', ru: 'Выше облаков', en: 'Above the Clouds', dru: 'Поднимись на 300 м', den: 'Climb 300 m', prize: 150, ok: () => save.climb >= 300 },
  { id: 'c1000', ru: 'Стратосфера', en: 'Stratosphere', dru: 'Поднимись на 1000 м', den: 'Climb 1000 m', prize: 600, ok: () => save.climb >= 1000 },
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
