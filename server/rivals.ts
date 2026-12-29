import { randomInt } from 'node:crypto';
import { Brain } from '../src/game/brain.ts';
import { DuelSim } from '../src/game/duel.ts';
import type { DuelPacket, Player, Profile, Style } from '../src/net/protocol.ts';

export type RosterEntry = [
  ru: string, en: string, skin: string, hat: string, trail: string, style: Style,
  cups: number, peak: number, climb: number, lv: number, stars: number, wins: number,
];

// Skin doubles as the permanent key of the character in a player's match history.
export const roster: RosterEntry[] = [
  ['Артём', 'Alex', 'lime', 'cap', 'leaf', 'swift', 145, 210, 184, 18, 46, 27],
  ['Даня', 'Dan', 'milk', 'chef', '', 'precise', 230, 310, 265, 22, 58, 42],
  ['Кирилл', 'Kyle', 'neon', 'phones', 'bolt', 'ink', 390, 460, 342, 26, 71, 68],
  ['Макс', 'Max', 'lava', 'horns', 'fire', 'bold', 520, 610, 418, 28, 77, 94],
  ['Алиса', 'Alice', 'bubble', 'cat', 'heart', 'swift', 180, 240, 215, 20, 54, 31],
  ['Егор', 'Ethan', 'frost', 'viking', 'snow', 'precise', 440, 510, 386, 27, 74, 81],
  ['Никита', 'Nick', 'ink', 'top', 'bubble', 'ink', 295, 360, 290, 24, 63, 53],
  ['Дима', 'Jake', 'honey', 'cowboy', '', 'bold', 120, 175, 148, 14, 35, 19],
  ['Влад', 'Vlad', 'ghost', 'prop', 'snow', 'swift', 350, 420, 312, 25, 67, 61],
  ['Соня', 'Sofia', 'galaxy', 'wizard', 'star', 'precise', 610, 720, 485, 30, 86, 118],
  ['Лиза', 'Liza', 'mint', 'sprout', 'leaf', 'ink', 95, 140, 126, 12, 31, 14],
  ['Рома', 'Ryan', 'cherry', 'cone', 'fire', 'bold', 260, 330, 244, 21, 55, 45],
  ['Илья', 'Liam', 'storm', 'pirate', 'bolt', 'swift', 485, 560, 405, 29, 80, 88],
  ['Тёма', 'Tim', 'grape', 'shroom', '', 'precise', 165, 220, 172, 16, 41, 24],
  ['Саша', 'Sasha', 'tide', 'coral', 'bubble', 'ink', 320, 390, 298, 23, 62, 57],
  ['Полина', 'Chloe', 'melon', 'duck', 'rainbow', 'bold', 210, 285, 230, 19, 50, 36],
  ['Маша', 'Maya', 'aurora', 'halo', 'star', 'swift', 575, 660, 452, 30, 83, 107],
  ['Ксюша', 'Kate', 'peach', 'hearts', 'heart', 'precise', 135, 190, 160, 15, 39, 22],
  ['Ваня', 'Evan', 'toxic', 'party', 'bolt', 'ink', 415, 495, 364, 27, 72, 74],
  ['Настя', 'Zoe', 'void', 'unicorn', 'rainbow', 'bold', 690, 780, 536, 30, 88, 142],
];

const bySkin = new Map(roster.map((entry) => [entry[2], entry]));

export function botEntry(skin: string): RosterEntry | undefined {
  return bySkin.get(skin);
}

export function opponent(
  ru: boolean,
  cups: number,
  previous?: string,
  history?: Record<string, [number, number]>,
  keyOf?: (id: string) => string,
): Player {
  const pool = roster.filter(q => 'bot-' + q[2] !== previous);
  const [name, en, skin, hat, trail, style] = pool[randomInt(pool.length)];
  const id = 'bot-' + skin;
  return {
    id,
    ...(keyOf ? { k: keyOf(id) } : {}),
    name: ru ? name : en,
    skin, hat, trail,
    cups: Math.max(0, cups + randomInt(-40, 41)),
    tg: true,
    bot: { style, vs: [...(history?.[skin] ?? [0, 0])] },
  };
}

export function botProfile(
  skin: string,
  k: string,
  ru: boolean,
  matchedCups: number | undefined,
  placeOf: (cups: number) => number,
  vs?: [number, number],
  sent?: boolean,
): Profile | null {
  const e = bySkin.get(skin);
  if (!e) return null;
  const [name, en, s, hat, trail, , baseCups, basePeak, climb, lv, stars, wins] = e;
  const cups = matchedCups ?? baseCups;
  const peak = Math.max(basePeak, cups);
  return {
    k,
    name: ru ? name : en,
    look: [s, hat, trail],
    me: false,
    fr: false,
    ...(vs && vs[0] + vs[1] ? { vs } : {}),
    ...(sent ? { sent: true } : {}),
    cups,
    peak,
    place: placeOf(cups),
    climb,
    lv,
    stars,
    wins: wins + (vs?.[1] ?? 0),
  };
}

/** Seat 1 runs on the server. Only a player's inputs can affect the outcome. */
export class BotRound {
  private brain: Brain;
  private sim: DuelSim;
  private lead = -9999;
  private sent = -100;
  private death = -1;
  constructor(seed: number, ms: number, style: Style, cups: number) {
    this.sim = new DuelSim(seed, 1, ms);
    this.brain = new Brain(this.sim, 1, seed, style, cups);
  }
  receive(m: DuelPacket) {
    const d = this.sim;
    if (!Number.isInteger(m.a) || !Number.isInteger(m.f) || m.a < 0 || m.f < 0 || m.k > d.tick + 120) return;
    if (m.q.some(([t, kind, x, y, p]) => !Number.isInteger(t) || t < 0 || t > m.k ||
      (kind !== 1 && (kind !== 0 || Math.hypot(x, y) > 1.001 || p < 0 || p > 1)))) return;
    d.receive({ ...m, s: [] });
    const lead = d.tick - m.k;
    this.lead = this.lead === -9999 ? lead : this.lead * 0.88 + lead * 0.12;
  }

  advance(elapsed: number, round: number) {
    const d = this.sim, target = Math.min(d.tick + 60, Math.floor(elapsed * 0.12));
    while (d.tick < target) {
      const step = Math.min(4, target - d.tick);
      d.advance(d.tick + step);
      this.brain.think(step / 120);
    }
    d.out.length = 0;
    const [a, b] = d.f;
    // Let late jumps rewind a provisional death before judging.
    if (!a.dead && !b.dead) this.death = -1;
    else if (this.death < 0) this.death = d.tick;
    const packet = d.tick - this.sent >= 10 ? d.packet(round, this.lead) : null;
    if (packet) this.sent = d.tick;
    const done = this.death >= 0 && d.tick - this.death >= 48;
    const winner = !a.dead ? 0 : !b.dead ? 1 :
      a.deadAt !== b.deadAt ? +(b.deadAt > a.deadAt) : +(b.metres > a.metres);
    return { packet, winner: done ? winner : null, played: a.launches > 0, metres: [a.metres, b.metres] };
  }
}
