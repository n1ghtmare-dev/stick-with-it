import { randomInt } from 'node:crypto';
import { Brain } from '../src/game/brain.ts';
import { DuelSim } from '../src/game/duel.ts';
import type { DuelPacket, Player, Style } from '../src/net/protocol.ts';

// Skin doubles as the permanent key of the character in a player's match history.
export const roster: [string, string, string, string, string, Style][] = [
  ['Шустрик', 'Dash', 'lime', 'cap', 'leaf', 'swift'],
  ['Пломбир', 'Sundae', 'milk', 'chef', '', 'precise'],
  ['Пиксель', 'Pixel', 'neon', 'phones', 'bolt', 'ink'],
  ['Искра', 'Spark', 'lava', 'horns', 'fire', 'bold'],
  ['Моти', 'Mochi', 'bubble', 'cat', 'heart', 'swift'],
  ['Север', 'North', 'frost', 'viking', 'snow', 'precise'],
  ['Клякса', 'Inky', 'ink', 'top', 'bubble', 'ink'],
  ['Манго', 'Mango', 'honey', 'cowboy', '', 'bold'],
  ['Сквозняк', 'Breeze', 'ghost', 'prop', 'snow', 'swift'],
  ['Луна', 'Luna', 'galaxy', 'wizard', 'star', 'precise'],
  ['Мята', 'Mint', 'mint', 'sprout', 'leaf', 'ink'],
  ['Бум', 'Boom', 'cherry', 'cone', 'fire', 'bold'],
  ['Вольт', 'Volt', 'storm', 'pirate', 'bolt', 'swift'],
  ['Финик', 'Fig', 'grape', 'shroom', '', 'precise'],
  ['Риф', 'Reef', 'tide', 'coral', 'bubble', 'ink'],
  ['Киви', 'Kiwi', 'melon', 'duck', 'rainbow', 'bold'],
  ['Лучик', 'Ray', 'aurora', 'halo', 'star', 'swift'],
  ['Персик', 'Peach', 'peach', 'hearts', 'heart', 'precise'],
  ['Неон', 'Glow', 'toxic', 'party', 'bolt', 'ink'],
  ['Комета', 'Comet', 'void', 'unicorn', 'rainbow', 'bold'],
];

export function opponent(ru: boolean, cups: number, previous?: string, history?: Record<string, [number, number]>): Player {
  const pool = roster.filter(q => 'bot-' + q[2] !== previous);
  const [name, en, skin, hat, trail, style] = pool[randomInt(pool.length)];
  return { id: 'bot-' + skin, name: ru ? name : en, skin, hat, trail, cups: Math.max(0, cups + randomInt(-40, 41)),
    bot: { style, vs: [...(history?.[skin] ?? [0, 0])] } };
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
