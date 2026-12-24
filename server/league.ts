/**
 * Weekly league: the best daily routes of the week added together. Only runs that the server has played back itself
 * count, so a made-up number cannot win a prize.
 */
import { PODIUM, closeOf, weekOf } from '../src/net/league.ts';
import type { Won } from '../src/net/protocol.ts';
import type { Store } from './store.ts';

/** Best metres by day, and when the sum last grew. */
export interface Racer { d: Record<string, number>; at: number }
/** Winners of the last closed week. */
export interface Podium { w: number; top: { id: string; v: number }[] }

/** Runs sent just before the end may still be waiting for their check. */
const GRACE = 10 * 60_000;
/** Prizes a player has not seen for so many weeks of winning are let go. */
const KEEP = 20;
const sum = (r: Racer) => Object.values(r.d).reduce((s, m) => s + m, 0);

export class League {
  private store: Store;
  constructor(store: Store) { this.store = store; }

  /** Whether this result would improve the player's week, so its tape is worth checking. `at` is when it was sent. */
  wants(id: string, day: number, metres: number, at: number): boolean {
    const w = weekOf(day), { league, podium, users } = this.store.data;
    return day > 0 && !!users[id] && at < closeOf(w) && w > podium.w && metres > (league[w]?.[id]?.d[day] ?? 0);
  }
  /** Adds a checked result. */
  add(id: string, day: number, metres: number, at: number) {
    if (!this.wants(id, day, metres, at)) return;
    const r = ((this.store.data.league[weekOf(day)] ??= {})[id] ??= { d: {}, at });
    r.d[day] = metres; r.at = Math.max(r.at, at);
    this.store.touched();
  }
  /** The whole table, best first. Equal sums: whoever got there first stays ahead. */
  table(week: number): { id: string; v: [sum: number, at: number]; days: number }[] {
    const { league, users } = this.store.data;
    return Object.entries(league[week] ?? {}).filter(([id]) => users[id]).map(([id, r]) => ({ id, v: [sum(r), r.at] as [number, number], days: Object.keys(r.d).length })).sort((a, b) => b.v[0] - a.v[0] || a.v[1] - b.v[1]);
  }
  /** Closes the weeks that are over and hands out the prizes, each week exactly once. */
  settle(now = Date.now()) {
    const { data } = this.store;
    for (const w of Object.keys(data.league).map(Number).sort((a, b) => a - b)) {
      if (now < closeOf(w) + GRACE) continue;
      const top = this.table(w).slice(0, PODIUM);
      top.forEach(({ id, v }, i) => { const u = data.users[id]; u.won = [...(u.won ?? []), { w, n: i + 1, v: v[0] }].slice(-KEEP); });
      data.podium = { w, top: top.map(({ id, v }) => ({ id, v: v[0] })) };
      delete data.league[w];
      this.store.touched();
    }
  }
  /** The week before is over, but its prizes are not given yet. */
  counting(week: number) { return !!this.store.data.league[week - 1]; }
  won(id: string): Won[] { return this.store.data.users[id]?.won ?? []; }
}
