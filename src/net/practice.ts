/** A referee for the training fight: speaks the same language as the duel server, but lives on the phone. */
import { BOT_LOOKS, BOT_NAMES } from '../game/brain.ts';
import { setOf } from '../ui/emotes.ts';
import { COUNTDOWN, WINS } from './protocol.ts';
import type { ClientMsg, Player, ServerMsg } from './protocol.ts';

export class Practice {
  onMessage: (m: ServerMsg) => void = () => {};
  private me: Player; private bot: Player;
  private score: [number, number] = [0, 0]; private round = 0; private live = false;
  /** Tick of death and metres, by seat. */
  private dead = [0, 0]; private m = [0, 0];
  private timers = new Set<number>();
  /** Metres of a blob that is still alive when the round ends. */
  private metres: () => [number, number];

  constructor(me: Player, ru: boolean, metres: () => [number, number]) {
    const k = Math.floor(Math.random() * BOT_NAMES.length), [skin, hat, trail] = BOT_LOOKS[k];
    this.me = me; this.metres = metres;
    this.bot = { id: '', name: BOT_NAMES[k][ru ? 0 : 1], skin, hat, trail };
  }
  private later(ms: number, f: () => void) { const t = window.setTimeout(() => { this.timers.delete(t); f(); }, ms); this.timers.add(t); }

  start() { this.onMessage({ t: 'room', code: 'BOT', you: 0, players: [this.me, this.bot] }); this.go(); }
  stop() { for (const t of this.timers) clearTimeout(t); this.timers.clear(); this.live = false; }
  private go() {
    this.round++; this.live = true; this.dead = [0, 0]; this.m = [0, 0];
    this.onMessage({ t: 'go', seed: Math.floor(Math.random() * 1e9), round: this.round, ms: COUNTDOWN, score: [...this.score] });
  }
  send(m: ClientMsg) {
    if (m.t === 'dead') this.died(0, m.m, m.k);
    else if (m.t === 'again') this.later(500, () => { this.score = [0, 0]; this.round = 0; this.go(); });
    // Sometimes it answers a joke with a joke.
    else if (m.t === 'emo' && Math.random() < 0.5) this.later(700 + Math.random() * 900, () => { const set = setOf(Date.now()); this.onMessage({ t: 'emo', e: set[Math.floor(Math.random() * set.length)] }); });
  }
  died(side: 0 | 1, metres: number, tick: number) {
    if (!this.live || this.dead[side]) return;
    const first = !this.dead[1 - side];
    this.dead[side] = Math.max(1, tick); this.m[side] = metres;
    if (first) this.later(400, () => this.judge());
  }
  private judge() {
    if (!this.live) return;
    this.live = false;
    const [a, b] = this.dead, now = this.metres(), w = !a ? 0 : !b ? 1 : a !== b ? +(b > a) : +(this.m[1] > this.m[0]);
    this.score[w]++;
    const over = this.score[w] >= WINS;
    this.onMessage({ t: 'end', winner: w, score: [...this.score], m: [a ? this.m[0] : now[0], b ? this.m[1] : now[1]], over });
    if (!over) this.later(3200, () => this.go());
  }
}
