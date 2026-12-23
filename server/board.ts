/** Leaderboards. Scores come from the client, so a run is opened first and its height is checked against the clock. */
import { randomBytes } from 'node:crypto';
import type { BoardKind, BoardRow, BoardView } from '../src/net/protocol.ts';
import type { Store } from './store.ts';

/** Nobody climbs faster: the best human runs stay under 10 m/s; the head start covers the powers that throw you up. */
const MAX_SPEED = 20, HEAD_START = 60, RUN_TTL = 3 * 3600_000, TOP = 50;
const utcDay = (now: number) => Math.floor(now / 86400000);

export class Board {
  private store: Store;
  private runs = new Map<string, { user: string; at: number; day: number }>();
  constructor(store: Store) { this.store = store; }

  /** Opens a run; `day` is 0 for a free climb. Players live in different time zones, so neighbours of the UTC day are fine. */
  open(user: string, day: number, now = Date.now()): string {
    if (day && !(Math.abs(day - utcDay(now)) <= 1)) return '';
    for (const [k, r] of this.runs) if (now - r.at > RUN_TTL || r.user === user) this.runs.delete(k);
    const id = randomBytes(12).toString('hex');
    this.runs.set(id, { user, at: now, day });
    return id;
  }

  /** Closes a run once. Returns false for unknown, foreign or impossible results. */
  submit(user: string, run: string, metres: number, now = Date.now()): boolean {
    const r = this.runs.get(run);
    if (!r || r.user !== user) return false;
    this.runs.delete(run);
    if (now - r.at > RUN_TTL || !Number.isInteger(metres) || metres < 1 || metres > ((now - r.at) / 1000) * MAX_SPEED + HEAD_START) return false;
    this.store.score(user, metres, r.day, now);
    return true;
  }

  view(kind: BoardKind, day: number, user: string, friends: boolean): BoardView {
    const { users, days } = this.store.data, mine = users[user]?.friends ?? {}, today = days[day] ?? {};
    const value = (id: string): [number, number] => {
      const u = users[id];
      return kind === 'day' ? today[id] ?? [0, 0] : kind === 'climb' ? u.best ?? [0, 0] : [u.cups ?? 0, 0];
    };
    const ids = kind === 'day' ? Object.keys(today).filter((id) => users[id]) : Object.keys(users);
    // Equal results: whoever got there first stays ahead.
    const all = ids.filter((id) => !friends || id === user || mine[id]).map((id) => ({ id, v: value(id) })).filter((q) => q.v[0] > 0).sort((a, b) => b.v[0] - a.v[0] || a.v[1] - b.v[1]);
    const row = (q: { id: string; v: [number, number] }, i: number): BoardRow => ({ k: this.store.keyOf(q.id), look: this.store.lookOf(q.id), n: i + 1, name: users[q.id].name, v: q.v[0], me: q.id === user, fr: !!mine[q.id] });
    const at = all.findIndex((q) => q.id === user);
    return { top: all.slice(0, TOP).map(row), me: at < 0 ? null : row(all[at], at), total: all.length };
  }
}
