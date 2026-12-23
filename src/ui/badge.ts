/** Rank emblem: a shield that grows waves, wings and a crown on the way up. */
import { TIERS, rankOf } from '../net/rank.ts';

let uid = 0;
export function badge(cups: number, tier = rankOf(cups).tier, dots = true): string {
  const t = TIERS[tier], step = rankOf(cups).step, id = 'rb' + ++uid, own = tier === rankOf(cups).tier;
  const wings = tier >= 3 ? `<path d="M22 44C8 40 2 28 3 16c7 7 14 9 21 9zM78 44c14-4 20-16 19-28-7 7-14 9-21 9z" fill="${t.b}"/><path d="M22 58C10 57 4 49 3 40c6 5 13 6 20 6zM78 58c12-1 18-9 19-18-6 5-13 6-20 6z" fill="${t.a}"/>` : '';
  const crown = tier >= 5 ? '<path d="M34 16l-4-15 11 7 9-9 9 9 11-7-4 15z" fill="#ffd257"/><path d="M34 16h32v4H34z" fill="#e09a12"/>' : '';
  const rays = tier === 6 ? `<g stroke="${t.a}" stroke-width="5" stroke-linecap="round"><path d="M50 -4v-8M14 6l-6-6M86 6l6-6"/></g>` : '';
  const waves = tier >= 1 ? `<path d="M24 62c6-6 10-6 15 0s10 6 15 0 10-6 15 0q4 4 7 2-4 14-26 23Q29 78 24 64z" fill="#fff" opacity="${tier >= 4 ? 0.62 : 0.4}"/>` : '';
  return `<svg class="badge" viewBox="0 -14 100 118" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${t.a}"/><stop offset="1" stop-color="${t.b}"/></linearGradient></defs>
    ${rays}${wings}<path d="M50 12c10 7 21 9 32 9 2 36-6 58-32 72C24 79 16 57 18 21c11 0 22-2 32-9z" fill="url(#${id})" stroke="#0d222b" stroke-width="5" stroke-linejoin="round"/>
    <path d="M50 19c9 5 17 7 26 7 0 7 0 12-1 18-14-9-34-9-50 0-1-6-1-11-1-18 9 0 17-2 26-7z" fill="#fff" opacity=".28"/>${waves}
    <path d="M50 28c5 10 14 17 14 28a14 14 0 0 1-28 0c0-11 9-18 14-28z" fill="#fff"/><path d="M43 57a7 7 0 0 0 7 7" fill="none" stroke="${t.b}" stroke-width="4" stroke-linecap="round"/>${crown}
    ${dots && own && step ? Array.from({ length: 3 }, (_, i) => `<circle cx="${36 + i * 14}" cy="99" r="5" fill="${i < 4 - step ? '#ffd257' : '#0d222b99'}"/>`).join('') : ''}</svg>`;
}
