/** Leaderboards. Scores come from the client, so a run is opened first and its height is checked against the clock. */
import { randomBytes } from 'node:crypto';
import { unpack } from '../src/game/tape.ts';
import type { BoardKind, BoardRow, BoardView, PassRow, PassView } from '../src/net/protocol.ts';
import { closeOf, weekOf } from '../src/net/league.ts';
import { League } from './league.ts';
import type { Store } from './store.ts';
import type { Tapes } from './tapes.ts';

/** Nobody climbs faster: the best human runs stay under 10 m/s; the head start covers the powers that throw you up. */
const MAX_SPEED = 20, HEAD_START = 60, RUN_TTL = 3 * 3600_000, TOP = 50;
const utcDay = (now: number) => Math.floor(now / 86400000);

export class Board {
  private store: Store;
  private tapes: Tapes | null;
  readonly league: League;
  private runs = new Map<string, { user: string; at: number; day: number; /** Height reached before the run was interrupted. */ base: number }>();
  constructor(store: Store, tapes: Tapes | null = null) { this.store = store; this.tapes = tapes; this.league = new League(store); }

  /** Opens a run; `day` is 0 for a free climb. Players live in different time zones, so neighbours of the UTC day are fine. */
  open(user: string, day: number, now = Date.now(), base = 0): string {
    if (day && !(Math.abs(day - utcDay(now)) <= 1)) return '';
    for (const [k, r] of this.runs) if (now - r.at > RUN_TTL || r.user === user) this.runs.delete(k);
    const id = randomBytes(12).toString('hex');
    this.runs.set(id, { user, at: now, day, base });
    return id;
  }
  /** Goes on with an interrupted run. The clock starts anew, so the height it already has is taken from its tape and not on trust. */
  async reopen(user: string, day: number, tape: string, now = () => Date.now()): Promise<string> {
    const q = unpack(tape), got = q?.kind === 'c' && q.n === day ? await this.tapes?.check(tape) : null;
    return this.open(user, day, now(), got?.metres ?? 0);
  }

  /** Closes a run once. Returns false for unknown, foreign or impossible results. `done` resolves when the tape of a record is in place. */
  done: Promise<void> = Promise.resolve();
  submit(user: string, run: string, metres: number, now = Date.now(), tape = ''): boolean {
    const r = this.runs.get(run);
    if (!r || r.user !== user) return false;
    this.runs.delete(run);
    if (now - r.at > RUN_TTL || !Number.isInteger(metres) || metres < 1 || metres > ((now - r.at) / 1000) * MAX_SPEED + HEAD_START + r.base) return false;
    const fell = this.store.score(user, metres, r.day, now), slots = [...(fell.best ? ['c'] : []), ...(fell.day ? ['d' + r.day] : [])];
    if (this.tapes) {
      // The old tape shows another run now.
      for (const s of slots) this.tapes.drop(this.store.keyOf(user), s);
      if (r.day && slots.length) this.tapes.prune(r.day);
      if (tape && (slots.length || this.league.wants(user, r.day, metres, now))) this.done = this.keep(user, tape, metres, r.day, slots, now);
    }
    return true;
  }
  private async keep(user: string, tape: string, metres: number, day: number, slots: string[], at: number) {
    const q = unpack(tape), t = this.tapes!, key = this.store.keyOf(user);
    if (q?.kind !== 'c' || q.n !== day) return;
    // A crowd at the end of the week must not cost anybody a result.
    for (let i = 0; t.full && i < 60; i++) await new Promise((ok) => setTimeout(ok, 2000));
    const got = await t.check(tape);
    if (got?.metres !== metres) { console.log('a tape does not match its result:', metres, got?.metres); return; }
    this.league.add(user, day, metres, at);
    for (const s of slots) {
      // A better run, or a request to forget the player, may have come in the meantime.
      const u = this.store.data.users[user], now = s === 'c' ? u?.best : u && this.store.data.days[day]?.[user];
      if (now?.[0] === metres) await t.write(key, s, tape);
    }
  }

  /** A finished level: the server plays the tape and believes only its own eyes. */
  async pass(user: string, tape: string, now = Date.now()): Promise<number | null> {
    const q = unpack(tape), t = this.tapes;
    if (q?.kind !== 'l' || !t) return null;
    const got = await t.check(tape), key = this.store.keyOf(user), slot = 'l' + q.n;
    if (!got?.won) return null;
    if (this.store.passed(user, q.n, got.launches, got.ticks, now, !t.has(key, slot))) await t.write(key, slot, tape);
    return q.n;
  }
  passes(level: number, user: string): PassView {
    const { users } = this.store.data, mine = users[user]?.friends ?? {}, t = this.tapes;
    const all = Object.keys(users).filter((id) => users[id].way?.[level] && t?.has(this.store.keyOf(id), 'l' + level)).map((id) => ({ id, w: users[id].way![level] })).sort((a, b) => a.w[0] - b.w[0] || a.w[1] - b.w[1] || a.w[2] - b.w[2]);
    const row = (q: (typeof all)[number], i: number): PassRow => ({ k: this.store.keyOf(q.id), look: this.store.lookOf(q.id), n: i + 1, name: users[q.id].name, v: q.w[0], t: Math.round(q.w[1] / 12) / 10, me: q.id === user, fr: !!mine[q.id], tp: true }), at = all.findIndex((q) => q.id === user);
    return { top: all.slice(0, 30).map(row), me: at < 0 ? null : row(all[at], at), total: all.length };
  }

  view(kind: BoardKind, day: number, user: string, friends: boolean, now = Date.now()): BoardView {
    if (kind === 'week') return this.week(day, user, friends, now);
    const { users, days } = this.store.data, mine = users[user]?.friends ?? {}, today = days[day] ?? {};
    const value = (id: string): [number, number] => {
      const u = users[id];
      return kind === 'day' ? today[id] ?? [0, 0] : kind === 'climb' ? u.best ?? [0, 0] : [u.cups ?? 0, 0];
    };
    const ids = kind === 'day' ? Object.keys(today).filter((id) => users[id]) : Object.keys(users);
    // Equal results: whoever got there first stays ahead.
    const all = ids.filter((id) => !friends || id === user || mine[id]).map((id) => ({ id, v: value(id) })).filter((q) => q.v[0] > 0).sort((a, b) => b.v[0] - a.v[0] || a.v[1] - b.v[1]);
    const row = (q: { id: string; v: [number, number] }, i: number): BoardRow => ({ k: this.store.keyOf(q.id), look: this.store.lookOf(q.id), n: i + 1, name: users[q.id].name, v: q.v[0], me: q.id === user, fr: !!mine[q.id], ...(kind !== 'rank' && this.tapes?.has(this.store.keyOf(q.id), kind === 'day' ? 'd' + day : 'c') ? { tp: true } : {}) });
    const at = all.findIndex((q) => q.id === user);
    return { top: all.slice(0, TOP).map(row), me: at < 0 ? null : row(all[at], at), total: all.length };
  }
  private week(day: number, user: string, friends: boolean, now: number): BoardView {
    const { users, podium } = this.store.data, mine = users[user]?.friends ?? {}, w = weekOf(Math.abs(day - utcDay(now)) <= 1 ? day : utcDay(now));
    const all = this.league.table(w).filter((q) => !friends || q.id === user || mine[q.id]), at = all.findIndex((q) => q.id === user);
    const row = (q: (typeof all)[number], i: number): BoardRow => ({ k: this.store.keyOf(q.id), look: this.store.lookOf(q.id), n: i + 1, name: users[q.id].name, v: q.v[0], days: q.days, me: q.id === user, fr: !!mine[q.id] });
    return {
      top: all.slice(0, TOP).map(row), me: at < 0 ? null : row(all[at], at), total: all.length,
      league: {
        week: w, ends: closeOf(w), ...(this.league.counting(w) ? { wait: true } : {}), won: this.league.won(user),
        past: podium.top.filter((p) => users[p.id]).map((p) => ({ k: this.store.keyOf(p.id), name: users[p.id].name, look: this.store.lookOf(p.id), v: p.v })),
      },
    };
  }
}
