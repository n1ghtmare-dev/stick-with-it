/** Ranks of random duels. Shared by the game and the server, so both always agree on the numbers. */
import { clamp } from '../core/math.ts';

export interface Tier { ru: string; en: string; /** Cups needed. */ at: number; a: string; b: string }
/** Water grows: from a drop to a tsunami. */
export const TIERS: Tier[] = [
  { ru: 'Капля', en: 'Droplet', at: 0, a: '#a9d3da', b: '#5c8f9b' },
  { ru: 'Лужа', en: 'Puddle', at: 100, a: '#e8a878', b: '#a3592b' },
  { ru: 'Ручей', en: 'Stream', at: 250, a: '#e6eef5', b: '#8ea6b8' },
  { ru: 'Река', en: 'River', at: 450, a: '#ffe07a', b: '#d08a12' },
  { ru: 'Море', en: 'Sea', at: 700, a: '#6ff0d8', b: '#118f94' },
  { ru: 'Океан', en: 'Ocean', at: 1000, a: '#76b6ff', b: '#2b48d8' },
  { ru: 'Цунами', en: 'Tsunami', at: 1400, a: '#ff9df5', b: '#8a2be0' },
];
/** Steps inside a tier: III, II, I. */
const STEPS = 3;

export interface Rank { tier: number; /** 3, 2, 1; 0 at the very top. */ step: number; from: number; /** Cups of the next step; equals `from` at the top. */ to: number; /** Progress to the next step, 0..1. */ p: number }
export function rankOf(cups: number): Rank {
  let tier = 0;
  while (tier < TIERS.length - 1 && cups >= TIERS[tier + 1].at) tier++;
  const from = TIERS[tier].at;
  if (tier === TIERS.length - 1) return { tier, step: 0, from, to: from, p: 1 };
  const next = TIERS[tier + 1].at, at = (k: number) => Math.round(from + ((next - from) * k) / STEPS);
  let k = STEPS - 1;
  while (k > 0 && cups < at(k)) k--;
  return { tier, step: STEPS - k, from: at(k), to: at(k + 1), p: clamp((cups - at(k)) / (at(k + 1) - at(k)), 0, 1) };
}
/** One number that grows with every promotion. */
export const heightOf = (cups: number) => { const r = rankOf(cups); return r.tier * STEPS + (r.step ? STEPS - r.step : 0); };
export const rankName = (cups: number, ru: boolean) => { const r = rankOf(cups), t = TIERS[r.tier]; return `${ru ? t.ru : t.en}${r.step ? ' ' + 'I'.repeat(r.step) : ''}`; };

/** Cups won or lost. Beating a stronger rival pays more, losing to one costs less. Beginners barely lose anything. */
export function cupsFor(mine: number, theirs: number, win: boolean): number {
  const edge = clamp(Math.round((theirs - mine) / 12), -12, 15);
  if (win) return 30 + edge;
  return -Math.min(mine, mine < TIERS[1].at ? 8 : 20 - Math.min(edge, 12));
}
