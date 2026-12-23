import type { SoundName } from '../audio/audio.ts';

/** The list of reactions and their rotation: everybody gets a new set at midnight and at noon, Moscow time. */
export type Mood = 'cool' | 'laugh' | 'scream' | 'clap' | 'fire' | 'cry' | 'kiss' | 'sleep' | 'cold' | 'dizzy' | 'hit' | 'lift' | 'love';
export type EmoId = 'cool' | 'laugh' | 'scream' | 'clap' | 'fire' | 'poop' | 'kiss' | 'cry' | 'clown' | 'boo' | 'chicken' | 'rich' | 'sleep' | 'disco' | 'bomb' | 'freeze' | 'ufo' | 'punch' | 'tornado' | 'tomato' | 'cat' | 'rocket';
export interface Emo { id: EmoId; e: string; ru: string; en: string; /** Face of the one who reacts. */ me: Mood; /** Face of the other one from the very start; scenes change it later on their own. */ foe?: Mood }

export const EMO_SOUND: Partial<Record<EmoId, SoundName>> = {
  cool: 'cool', laugh: 'laugh', scream: 'scream', fire: 'flame', poop: 'fart', kiss: 'kiss', cry: 'cry', clown: 'honk', boo: 'boo', chicken: 'cluck', rich: 'cash', sleep: 'snore', disco: 'disco', bomb: 'fuse',
  freeze: 'freeze', ufo: 'ufo', tornado: 'wind', cat: 'meow', rocket: 'ignite',
};
/** Position in this list goes over the network: only ever add to the end. */
export const EMOS: Emo[] = [
  { id: 'cool', e: '😎', ru: 'Крутой', en: 'Cool', me: 'cool' },
  { id: 'laugh', e: '😂', ru: 'Угар', en: 'LOL', me: 'laugh' },
  { id: 'scream', e: '😱', ru: 'Ужас', en: 'Scream', me: 'scream' },
  { id: 'clap', e: '👏', ru: 'Хлоп', en: 'Clap', me: 'clap' },
  { id: 'fire', e: '🔥', ru: 'Огонь', en: 'Fire', me: 'fire' },
  { id: 'poop', e: '💩', ru: 'Привет', en: 'Oops', me: 'laugh' },
  { id: 'kiss', e: '😘', ru: 'Чмок', en: 'Kiss', me: 'kiss' },
  { id: 'cry', e: '😭', ru: 'Потоп', en: 'Flood', me: 'cry' },
  { id: 'clown', e: '🤡', ru: 'Клоун', en: 'Clown', me: 'laugh', foe: 'dizzy' },
  { id: 'boo', e: '👻', ru: 'Бу!', en: 'Boo!', me: 'laugh' },
  { id: 'chicken', e: '🐔', ru: 'Ко-ко', en: 'Chicken', me: 'laugh' },
  { id: 'rich', e: '🤑', ru: 'Богач', en: 'Rich', me: 'cool' },
  { id: 'sleep', e: '😴', ru: 'Скукота', en: 'Boring', me: 'sleep' },
  { id: 'disco', e: '🕺', ru: 'Диско', en: 'Disco', me: 'clap', foe: 'clap' },
  { id: 'bomb', e: '💣', ru: 'Бабах', en: 'Boom', me: 'cool' },
  { id: 'freeze', e: '🥶', ru: 'Заморозка', en: 'Freeze', me: 'cool', foe: 'cold' },
  { id: 'ufo', e: '🛸', ru: 'Похищение', en: 'Abduct', me: 'laugh' },
  { id: 'punch', e: '🥊', ru: 'Нокаут', en: 'Knockout', me: 'clap' },
  { id: 'tornado', e: '🌪️', ru: 'Торнадо', en: 'Tornado', me: 'dizzy', foe: 'dizzy' },
  { id: 'tomato', e: '🍅', ru: 'Помидор', en: 'Tomato', me: 'laugh' },
  { id: 'cat', e: '🐱', ru: 'Котик', en: 'Kitty', me: 'love', foe: 'scream' },
  { id: 'rocket', e: '🚀', ru: 'Улетаю', en: 'Lift-off', me: 'fire', foe: 'scream' },
];
/** The last two are sold in the shop only. */
export const CLASSIC = 5, ROTATING = 20;
export const HALF_DAY = 12 * 3600_000;
const MSK = 3 * 3600_000;

/** Two loved classics and three fresh ones; neighbouring sets never share a reaction. */
export function setOf(now: number): number[] {
  const p = Math.floor((now + MSK) / HALF_DAY), fresh = ROTATING - CLASSIC;
  // The stride mixes neighbours of the list, and three steps of it never meet the previous three.
  const pick = (k: number) => CLASSIC + (k * 4) % fresh;
  return [(2 * p) % CLASSIC, pick(3 * p), (2 * p + 1) % CLASSIC, pick(3 * p + 1), pick(3 * p + 2)];
}
/** Milliseconds until the next set. */
export const setLeft = (now: number) => HALF_DAY - ((now + MSK) % HALF_DAY);
export const emoAt = (id: string) => EMOS.findIndex((e) => e.id === id);
