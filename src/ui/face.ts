/** A little actor for the result screen: one SVG blob whose moods are switched with a class. */
import type { Skin } from '../game/goods.ts';
import type { Mood } from './emotes.ts';

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
let uid = 0;

/** `rest` is the mood to fall back to: happy for the winner, sad for the loser. */
export function face(s: Skin, hat: string, rest: 'happy' | 'sad'): string {
  const id = 'fg' + ++uid;
  return `<svg class="actor" data-rest="${rest}" viewBox="0 0 120 130" aria-hidden="true">
  <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${hex(s.a)}"/><stop offset="1" stop-color="${hex(s.b)}"/></linearGradient></defs>
  <g class="body">
    <path d="M60 28c30 0 46 22 46 48 0 27-19 42-46 42S14 103 14 76c0-26 16-48 46-48z" fill="url(#${id})"/>
    <ellipse cx="40" cy="44" rx="13" ry="6.500" fill="#fff" opacity=".6" transform="rotate(-24 40 44)"/>
    <g class="eyes"><circle cx="43" cy="68" r="13" fill="#fff"/><circle cx="77" cy="66" r="11.500" fill="#fff"/><g class="pup"><circle cx="46" cy="69" r="6.500" fill="#0b1020"/><circle cx="79" cy="67" r="5.800" fill="#0b1020"/></g></g>
    <g class="shut" fill="none" stroke="#0b1020" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"><path d="M33 62l15 7-15 7"/><path d="M87 60l-15 7 15 7"/></g>
    <g class="lids" fill="none" stroke="#0b1020" stroke-width="5" stroke-linecap="round"><path d="M31 68c6 7 17 7 23 0"/><path d="M67 66c6 7 15 7 21 0"/></g>
    <g class="lovers" fill="#ff3d6e"><path d="M43 84C24 70 32 55 43 63c11-8 19 7 0 21z"/><path d="M78 82C59 68 67 53 78 61c11-8 19 7 0 21z"/></g>
    <g class="tears" fill="#8fe6ff"><path d="M24 78c-5 7-6 9-6 12a5.500 5.500 0 0 0 11 0c0-3-1-5-5-12z"/><path d="M96 76c-5 7-6 9-6 12a5.500 5.500 0 0 0 11 0c0-3-1-5-5-12z"/></g>
    <path class="m-happy" d="M45 88c4 11 26 11 31 0z" fill="#10142b"/>
    <path class="m-sad" d="M48 98c5-9 19-9 25 0" fill="none" stroke="#10142b" stroke-width="5" stroke-linecap="round"/>
    <g class="m-open"><path d="M39 84c2 27 40 27 43 0z" fill="#10142b"/><path d="M49 98c7-6 17-6 24 0-6 7-18 7-24 0z" fill="#ff6b7f"/></g>
    <ellipse class="m-o" cx="61" cy="97" rx="9" ry="13" fill="#10142b"/>
    <g class="shades"><path d="M24 58h72l-4 14c-3 9-22 9-25 0l-3-7h-6l-3 7c-3 9-22 9-26 0z" fill="#10142b"/><path d="M34 62l8 0-7 9zM74 62l8 0-7 9z" fill="#fff" opacity=".45"/></g>
    ${hat ? `<image class="cap" href="${hat}" x="32" y="-6" width="56" height="44" preserveAspectRatio="xMidYMax meet"/>` : ''}
  </g></svg>`;
}

const LENGTH: Record<Mood, number> = { cool: 1700, laugh: 1300, scream: 1100, clap: 1000, fire: 1400, cry: 2600, kiss: 800, sleep: 2600, cold: 2300, dizzy: 1500, hit: 460, lift: 2100, love: 1700 };
/** Plays a mood once and returns to rest; a new tap restarts it. */
export function act(box: Element | null, mood: Mood) {
  const f = box?.querySelector<SVGElement & { timer?: number }>('.actor');
  if (!f) return;
  f.setAttribute('class', 'actor');
  void f.getBoundingClientRect();
  f.setAttribute('class', `actor a-${mood}`);
  clearTimeout(f.timer);
  f.timer = window.setTimeout(() => f.setAttribute('class', 'actor'), LENGTH[mood]);
}
