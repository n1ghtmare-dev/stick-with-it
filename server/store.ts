/** Tiny JSON database: enough for tens of thousands of players, written atomically. */
import type { AdminData } from '../src/admin/types.ts';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

export type Score = [metres: number, at: number];
export interface User { name: string; lang: 'ru' | 'en'; src: string; at: number; seen: number; friends: Record<string, [wins: number, losses: number]>; best?: Score; wins?: number;
  /** Telegram username, phone type, days with a visit, seconds in the game, launches of the app. */
  un?: string; plat?: string; days?: number[]; time?: number; opens?: number;
  /** Own report of the game: bit per finished level, stars, drops, app launches of the blob, pops. */
  pr?: Progress }
export interface Progress { lv: number; stars: number; drops: number; jumps: number; pops: number }
/** The owner thinks in Moscow days. */
export const dayOf = (ms: number) => Math.floor((ms + 3 * 3600_000) / 86400_000);
interface Data { users: Record<string, User>; duels: number; /** Telegram id of the owner. */ admin?: string; /** New players the owner has not been told about yet. */ news: string[]; /** Duels and seconds played per day. */ log: Record<string, { d: number; t: number }>; /** Daily route results by day number. */ days: Record<string, Record<string, Score>> }

export class Store {
  private file: string;
  private dirty = false;
  data: Data = { users: {}, duels: 0, days: {}, log: {}, news: [] };

  constructor(file: string) {
    this.file = file;
    if (existsSync(file)) this.data = { ...this.data, ...JSON.parse(readFileSync(file, 'utf8')) };
    // Wins used to be kept per friend only.
    for (const u of Object.values(this.data.users)) u.wins ??= Object.values(u.friends).reduce((s, [w]) => s + w, 0);
    for (const u of Object.values(this.data.users)) u.days ??= [...new Set([dayOf(u.at), dayOf(u.seen)])];
    setInterval(() => this.flush(), 3000).unref();
  }
  /** Creates or refreshes a player; the traffic source is remembered only once. */
  touch(id: string, name: string, lang: string, src = ''): User {
    if (!this.data.users[id] && id !== this.data.admin) this.data.news.push(id);
    const now = Date.now(), u = (this.data.users[id] ??= { name, lang: 'en', src, at: now, seen: now, friends: {} });
    u.name = name; u.lang = /^(ru|uk|be|kk|ky|uz|tg|hy|az)/.test(lang) ? 'ru' : 'en'; u.seen = now;
    const d = dayOf(now), days = (u.days ??= []);
    if (days[days.length - 1] !== d) { days.push(d); if (days.length > 180) days.shift(); }
    this.dirty = true;
    return u;
  }
  private today(now = Date.now()) { return (this.data.log[dayOf(now)] ??= { d: 0, t: 0 }); }
  /** Adds time spent in the game. */
  spend(id: string, sec: number) {
    const u = this.data.users[id];
    if (!u || !(sec > 0)) return;
    u.time = (u.time ?? 0) + sec; u.seen = Date.now(); this.today().t += sec;
    this.dirty = true;
  }
  /** Details the game reports about itself; everything is clamped, nothing is trusted for the leaderboards. */
  report(id: string, m: { un?: unknown; plat?: unknown; open?: unknown; pr?: unknown }) {
    const u = this.data.users[id], num = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0);
    if (!u) return;
    if (typeof m.un === 'string') u.un = /^\w{3,32}$/.test(m.un) ? m.un : undefined;
    if (typeof m.plat === 'string' && /^[a-z_]{2,16}$/.test(m.plat)) u.plat = m.plat;
    if (m.open) u.opens = (u.opens ?? 0) + 1;
    if (Array.isArray(m.pr)) { const [lv, stars, drops, jumps, pops] = m.pr as unknown[]; u.pr = { lv: num(lv, 2 ** 30 - 1), stars: num(stars, 90), drops: num(drops, 1e7), jumps: num(jumps, 1e8), pops: num(pops, 1e7) }; }
    this.dirty = true;
  }
  /** Keeps the best result; `day` is 0 outside the daily route. */
  score(id: string, metres: number, day: number, at: number) {
    const u = this.data.users[id], { days } = this.data;
    if (!u) return;
    if (metres > (u.best?.[0] ?? 0)) u.best = [metres, at];
    if (day) {
      const d = (days[day] ??= {});
      if (metres > (d[id]?.[0] ?? 0)) d[id] = [metres, at];
      for (const k of Object.keys(days)) if (+k < day - 7) delete days[k];
    }
    this.dirty = true;
  }
  befriend(a: string, b: string) {
    const { users } = this.data;
    if (!users[a] || !users[b] || a === b) return;
    users[a].friends[b] ??= [0, 0]; users[b].friends[a] ??= [0, 0];
    this.dirty = true;
  }
  unfriend(a: string, b: string) {
    delete this.data.users[a]?.friends[b]; delete this.data.users[b]?.friends[a];
    this.dirty = true;
  }
  /** Erases a player everywhere, other people's friend lists included. */
  forget(id: string) {
    const { users, days } = this.data;
    delete users[id];
    this.data.news = this.data.news.filter((n) => n !== id);
    for (const u of Object.values(users)) delete u.friends[id];
    for (const d of Object.values(days)) delete d[id];
    this.dirty = true;
    // A promise to delete should not wait for the next autosave.
    this.flush();
  }
  result(winner: string, loser: string) {
    this.data.duels++; this.today().d++;
    const w = this.data.users[winner]?.friends[loser], l = this.data.users[loser]?.friends[winner];
    if (w) w[0]++;
    // Only matches between two known players count for the board.
    const u = this.data.users[winner];
    if (u && this.data.users[loser]) u.wins = (u.wins ?? 0) + 1;
    if (l) l[1]++;
    this.dirty = true;
  }
  stats() {
    const all = Object.values(this.data.users), day = Date.now() - 86400000, by = new Map<string, number>();
    for (const u of all) by.set(u.src, (by.get(u.src) ?? 0) + 1);
    return { users: all.length, fresh: all.filter((u) => u.at > day).length, active: all.filter((u) => u.seen > day).length, duels: this.data.duels, sources: [...by].sort((a, b) => b[1] - a[1]).slice(0, 30) };
  }
  told(ids: string[]) { const s = new Set(ids); this.data.news = this.data.news.filter((id) => !s.has(id)); this.dirty = true; }
  setAdmin(id: string) { this.data.admin = id; this.dirty = true; }
  /** Everything the owner's dashboard shows. */
  admin(online: (id: string) => boolean): AdminData {
    const { users, log, duels } = this.data, today = dayOf(Date.now());
    return {
      now: Date.now(), today, duels,
      log: Object.entries(log).map(([d, v]): [number, number, number] => [+d, v.d, Math.round(v.t)]),
      users: Object.entries(users).map(([id, u]) => ({
        id, name: u.name, un: u.un ?? '', lang: u.lang, src: u.src, plat: u.plat ?? '', at: u.at, seen: u.seen, on: online(id), days: u.days ?? [], opens: u.opens ?? 0, time: Math.round(u.time ?? 0),
        lv: u.pr?.lv ?? 0, stars: u.pr?.stars ?? 0, drops: u.pr?.drops ?? 0, jumps: u.pr?.jumps ?? 0, pops: u.pr?.pops ?? 0, best: u.best?.[0] ?? 0, wins: u.wins ?? 0,
        losses: Object.values(u.friends).reduce((s, [, l]) => s + l, 0), friends: Object.keys(u.friends).map((f) => users[f]?.name).filter(Boolean),
      })).sort((a, b) => b.seen - a.seen).slice(0, 5000),
    };
  }
  flush() {
    if (!this.dirty) return;
    this.dirty = false;
    writeFileSync(this.file + '.tmp', JSON.stringify(this.data), { mode: 0o600 });
    renameSync(this.file + '.tmp', this.file);
  }
}
