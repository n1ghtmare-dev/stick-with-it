/** Tiny JSON database: enough for tens of thousands of players, written atomically. */
import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
import type { AdminData } from '../src/admin/types.ts';
import { cupsFor, rankName } from '../src/net/rank.ts';
import { BOT_WIN, BOT_LOSS } from '../src/net/protocol.ts';
import type { Podium, Racer } from './league.ts';
import type { Ask, Look, Profile, Refs, Won } from '../src/net/protocol.ts';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

export type Score = [metres: number, at: number];
export interface User { name: string; lang: 'ru' | 'en'; src: string; at: number; seen: number; friends: Record<string, [wins: number, losses: number]>; best?: Score; wins?: number;
  /** Telegram username, phone type, days with a visit, seconds in the game, launches of the app. */
  un?: string; plat?: string; days?: number[]; time?: number; opens?: number;
  /** Own report of the game: bit per finished level, stars, drops, app launches of the blob, pops. */
  pr?: Progress;
  /** What the blob wears. */
  look?: Look;
  /** Random duels: cups now, the best ever, matches played. */
  cups?: number; peak?: number; rated?: number;
  rivals?: Record<string, [wins: number, losses: number]>;
  /** Friendship offers waiting for an answer: who and when. */
  asks?: Record<string, number>;
  /** Own invitation code, who invited this player, whom this player has invited; `ok` once the newcomer has really played. */
  code?: string; by?: string; refs?: string[]; ok?: boolean;
  /** Wants a message when somebody looks for a fight; when the last one was sent. */
  bell?: boolean; rung?: number;
  /** Best checked passages: level → launches, steps, when. */
  way?: Record<string, [launches: number, ticks: number, at: number]>;
  /** Prize places in the weekly league; the game remembers which ones have been taken. */
  won?: Won[] }
export interface Progress { lv: number; stars: number; drops: number; jumps: number; pops: number }
/** The owner thinks in Moscow days. */
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const newCode = (length = 6) => Array.from({ length }, () => ABC[randomInt(ABC.length)]).join('');
/** Lets a player point at another one without learning the Telegram id. */
const alias = (from: string, to: string) => createHash('sha256').update(`${from}>${to}`).digest('hex').slice(0, 12);
export const dayOf = (ms: number) => Math.floor((ms + 3 * 3600_000) / 86400_000);
export type DareStep = 'made' | 'open' | 'play' | 'beat';
export interface FriendNotice { from: string; to: string; at: number; tries: number; next: number; /** Absent on offers saved by earlier versions. */ accepted?: boolean }
interface Data { users: Record<string, User>; duels: number; /** Secret behind the profile keys. */ salt: string; /** Telegram id of the owner. */ admin?: string; /** New players the owner has not been told about yet. */ news: string[]; /** Duels and seconds played per day. */ log: Record<string, { d: number; t: number }>; /** Daily route results by day number. */ days: Record<string, Record<string, Score>>; /** Weekly league: week → player. Closed weeks leave only the podium. */ league: Record<string, Record<string, Racer>>; podium: Podium; /** Challenges: put behind a link, opened, played, beaten. */ dares: Record<DareStep, number> }

export class Store {
  private file: string;
  private dirty = false;
  private codes = new Map<string, string>();
  /** Profile keys both ways. */
  private keys = new Map<string, string>(); private owners = new Map<string, string>();
  /** An invited newcomer has started to play. */
  onRef: (inviter: string, newcomer: string) => void = () => {};
  data: Data & { notices: FriendNotice[] } = { users: {}, duels: 0, days: {}, log: {}, news: [], notices: [], salt: '', league: {}, podium: { w: 0, top: [] }, dares: { made: 0, open: 0, play: 0, beat: 0 } };

  constructor(file: string) {
    this.file = file;
    if (existsSync(file)) this.data = { ...this.data, ...JSON.parse(readFileSync(file, 'utf8')) };
    // Wins used to be kept per friend only.
    for (const u of Object.values(this.data.users)) u.wins ??= Object.values(u.friends).reduce((s, [w]) => s + w, 0);
    for (const u of Object.values(this.data.users)) u.days ??= [...new Set([dayOf(u.at), dayOf(u.seen)])];
    for (const [id, u] of Object.entries(this.data.users)) if (u.code) this.codes.set(u.code, id);
    if (!this.data.salt) { this.data.salt = randomBytes(16).toString('hex'); this.dirty = true; }
    for (const id of Object.keys(this.data.users)) this.keyOf(id);
    setInterval(() => this.flush(), 3000).unref();
  }
  /** Creates or refreshes a player; the traffic source and the inviter are remembered only once. */
  touch(id: string, name: string, lang: string, src = '', by = ''): User {
    const fresh = !this.data.users[id];
    if (fresh && id !== this.data.admin) this.data.news.push(id);
    const now = Date.now(), u = (this.data.users[id] ??= { name, lang: 'en', src, at: now, seen: now, friends: {} });
    u.name = name; u.lang = /^(ru|uk|be|kk|ky|uz|tg|hy|az)/.test(lang) ? 'ru' : 'en'; u.seen = now;
    const d = dayOf(now), days = (u.days ??= []);
    if (days[days.length - 1] !== d) { days.push(d); if (days.length > 180) days.shift(); }
    const host = fresh && by !== id ? this.data.users[by] : undefined;
    if (host) { u.by = by; (host.refs ??= []).push(id); this.befriend(id, by); }
    this.dirty = true;
    return u;
  }
  /** The code a player puts into invitation links. */
  codeOf(id: string): string {
    const u = this.data.users[id];
    if (!u) return '';
    if (!u.code) { do u.code = newCode(); while (this.codes.has(u.code)); this.codes.set(u.code, id); this.dirty = true; }
    return u.code;
  }
  /** Public key of a profile. Unlike a plain hash it cannot be turned back into a Telegram id. */
  keyOf(id: string): string {
    let k = this.keys.get(id);
    if (!k) { k = createHmac('sha256', this.data.salt).update(id).digest('hex').slice(0, 16); this.keys.set(id, k); this.owners.set(k, id); }
    return k;
  }
  byKey(k: string): string { const id = this.owners.get(k) ?? ''; return this.data.users[id] ? id : ''; }
  lookOf(id: string): Look { return this.data.users[id]?.look ?? ['drop', '', '']; }
  setLook(id: string, look: Look) { const u = this.data.users[id]; if (u && String(u.look) !== String(look)) { u.look = look; this.dirty = true; } }
  placeOf(cups: number): number {
    return cups ? 1 + Object.values(this.data.users).filter((q) => (q.cups ?? 0) > cups).length : 0;
  }
  profile(id: string, viewer: string, online: boolean): Profile {
    const { users } = this.data, u = users[id], cups = u.cups ?? 0, vs = users[viewer]?.friends[id];
    let lv = 0;
    for (let b = u.pr?.lv ?? 0; b; b &= b - 1) lv++;
    return {
      k: this.keyOf(id), name: u.name, look: this.lookOf(id), me: id === viewer, fr: !!vs, ...(vs ? { on: online, vs, id } : {}), ...(u.asks?.[viewer] ? { sent: true } : {}),
      cups, peak: Math.max(u.peak ?? 0, cups), place: this.placeOf(cups),
      climb: u.best?.[0] ?? 0, lv, stars: u.pr?.stars ?? 0, wins: u.wins ?? 0,
    };
  }
  byCode(code: string) { return this.codes.get(code) ?? ''; }
  refs(id: string): Refs {
    const { users } = this.data, u = users[id];
    return { code: this.codeOf(id), by: users[u?.by ?? '']?.name ?? '', ...(users[u?.by ?? ''] ? { byLook: this.lookOf(u!.by!) } : {}), list: (u?.refs ?? []).filter((r) => users[r]).slice(-100).map((r) => ({ k: alias(r, id), name: users[r].name, ok: !!users[r].ok, look: this.lookOf(r) })) };
  }
  /** The inviter is rewarded for a friend who plays, not for a click. */
  private settled(id: string) {
    const u = this.data.users[id];
    if (!u?.by || u.ok) return;
    u.ok = true; this.dirty = true;
    this.onRef(u.by, id);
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
    if (u.pr && u.pr.lv > 0) this.settled(id);
  }
  /** Keeps the best result; `day` is 0 outside the daily route. Tells which records have fallen. */
  score(id: string, metres: number, day: number, at: number): { best: boolean; day: boolean } {
    const fell = { best: false, day: false };
    const u = this.data.users[id], { days } = this.data;
    if (!u) return fell;
    if (metres > (u.best?.[0] ?? 0)) { u.best = [metres, at]; fell.best = true; }
    if (day) {
      const d = (days[day] ??= {});
      if (metres > (d[id]?.[0] ?? 0)) { d[id] = [metres, at]; fell.day = true; }
      for (const k of Object.keys(days)) if (+k < day - 7) delete days[k];
    }
    this.dirty = true;
    return fell;
  }
  /** A checked passage of a level; true when it beats the player's own one: fewer launches, then less time. */
  passed(id: string, level: number, launches: number, ticks: number, at: number, force = false): boolean {
    const u = this.data.users[id], was = u?.way?.[level];
    if (!u || (was && !force && (was[0] < launches || (was[0] === launches && was[1] <= ticks)))) return false;
    (u.way ??= {})[level] = [launches, ticks, at];
    this.dirty = true;
    return true;
  }
  befriend(a: string, b: string) {
    const { users } = this.data;
    if (!users[a] || !users[b] || a === b) return;
    users[a].friends[b] ??= [0, 0]; users[b].friends[a] ??= [0, 0];
    delete users[a].asks?.[b]; delete users[b].asks?.[a];
    this.dirty = true;
  }
  /** Returns true when the offer is new and worth a message. */
  ask(from: string, to: string): boolean {
    const { users } = this.data, u = users[to];
    if (!users[from] || !u || from === to || u.friends[from]) return false;
    if (u.asks?.[from]) return false;
    const at = Date.now();
    (u.asks ??= {})[from] = at;
    const all = Object.entries(u.asks).sort((a, b) => b[1] - a[1]);
    if (all.length > 30) u.asks = Object.fromEntries(all.slice(0, 30));
    this.data.notices.push({ from, to, at, next: at, tries: 0 });
    this.dirty = true;
    return true;
  }
  asks(id: string): Ask[] {
    const { users } = this.data;
    return Object.entries(users[id]?.asks ?? {}).filter(([f]) => users[f]).sort((a, b) => b[1] - a[1])
      .map(([f]) => ({ k: this.keyOf(f), look: this.lookOf(f), name: users[f].name, cups: users[f].cups ?? 0 }));
  }
  /** Settles an offer by its key; returns the other player when they have become friends. */
  answer(id: string, key: string, yes: boolean): string {
    const u = this.data.users[id], from = Object.keys(u?.asks ?? {}).find((f) => this.keyOf(f) === key);
    if (!u || !from) return '';
    delete u.asks![from];
    this.dirty = true;
    if (!yes || !this.data.users[from]) return '';
    this.befriend(id, from);
    const at = Date.now();
    this.data.notices.push({ from: id, to: from, accepted: true, at, next: at, tries: 0 });
    return from;
  }
  unfriend(a: string, b: string) {
    delete this.data.users[a]?.friends[b]; delete this.data.users[b]?.friends[a];
    this.data.notices = this.data.notices.filter(n => !n.accepted || !((n.to === a && n.from === b) || (n.to === b && n.from === a)));
    this.dirty = true;
  }
  /** Erases a player everywhere, other people's friend lists included. */
  forget(id: string) {
    const { users, days } = this.data;
    if (users[id]?.code) this.codes.delete(users[id].code);
    delete users[id];
    this.data.news = this.data.news.filter((n) => n !== id);
    this.data.notices = this.data.notices.filter(n => n.from !== id && n.to !== id);
    for (const u of Object.values(users)) {
      delete u.friends[id]; delete u.asks?.[id];
      if (u.by === id) delete u.by;
      if (u.refs?.includes(id)) u.refs = u.refs.filter((r) => r !== id);
    }
    for (const d of [...Object.values(days), ...Object.values(this.data.league)]) delete d[id];
    this.data.podium.top = this.data.podium.top.filter((p) => p.id !== id);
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
    this.settled(winner); this.settled(loser);
  }
  /** Characters have no user account, board entry or social activity. */
  rateBot(id: string, skin: string, win: boolean, played: boolean) {
    const u = this.data.users[id];
    if (!u) return null;
    const before = u.cups ?? 0;
    u.cups = Math.max(0, before + (win ? (played ? BOT_WIN : 0) : -BOT_LOSS));
    u.peak = Math.max(u.peak ?? 0, u.cups);
    u.rated = (u.rated ?? 0) + 1;
    if (win) u.wins = (u.wins ?? 0) + 1;
    const vs = ((u.rivals ??= {})[skin] ??= [0, 0]);
    vs[win ? 0 : 1]++;
    this.dirty = true;
    return { cups: u.cups, diff: u.cups - before };
  }
  /** Moves the cups of a random duel. Both players must be known to the server. */
  rate(winner: string, loser: string): { won: number; lost: number } | null {
    const w = this.data.users[winner], l = this.data.users[loser];
    if (!w || !l || w === l) return null;
    const a = w.cups ?? 0, b = l.cups ?? 0, won = cupsFor(a, b, true), lost = cupsFor(b, a, false);
    w.cups = a + won; l.cups = b + lost; w.peak = Math.max(w.peak ?? 0, w.cups);
    w.rated = (w.rated ?? 0) + 1; l.rated = (l.rated ?? 0) + 1;
    this.dirty = true;
    return { won, lost };
  }
  /** Counts what happens to challenges, without names. */
  dare(e: DareStep) { this.data.dares[e]++; this.dirty = true; }
  setBell(id: string, on: boolean) { const u = this.data.users[id]; if (u) { u.bell = on; this.dirty = true; } }
  /** Players who asked to be called for a fight and have not been bothered lately. */
  ringers(now: number, skip: (id: string) => boolean, limit = 8): string[] {
    const out = Object.entries(this.data.users).filter(([id, u]) => u.bell && now - (u.rung ?? 0) > 3 * 3600_000 && !skip(id)).sort((a, b) => b[1].seen - a[1].seen).slice(0, limit);
    for (const [, u] of out) u.rung = now;
    if (out.length) this.dirty = true;
    return out.map(([id]) => id);
  }
  stats() {
    const all = Object.values(this.data.users), day = Date.now() - 86400000, by = new Map<string, number>();
    for (const u of all) by.set(u.src, (by.get(u.src) ?? 0) + 1);
    return { users: all.length, fresh: all.filter((u) => u.at > day).length, active: all.filter((u) => u.seen > day).length, duels: this.data.duels, dares: this.data.dares, sources: [...by].sort((a, b) => b[1] - a[1]).slice(0, 30) };
  }
  told(ids: string[]) { const s = new Set(ids); this.data.news = this.data.news.filter((id) => !s.has(id)); this.dirty = true; }
  /** Something in `data` was changed from outside: save it. */
  touched() { this.dirty = true; }
  setAdmin(id: string) { this.data.admin = id; this.dirty = true; }
  /** Everything the owner's dashboard shows. */
  admin(online: (id: string) => boolean): AdminData {
    const { users, log, duels } = this.data, today = dayOf(Date.now());
    return {
      now: Date.now(), today, duels,
      log: Object.entries(log).map(([d, v]): [number, number, number] => [+d, v.d, Math.round(v.t)]),
      users: Object.entries(users).map(([id, u]) => ({
        id, name: u.name, un: u.un ?? '', lang: u.lang, src: u.src, plat: u.plat ?? '', at: u.at, seen: u.seen, on: online(id), days: u.days ?? [], opens: u.opens ?? 0, time: Math.round(u.time ?? 0),
        lv: u.pr?.lv ?? 0, stars: u.pr?.stars ?? 0, drops: u.pr?.drops ?? 0, jumps: u.pr?.jumps ?? 0, pops: u.pr?.pops ?? 0, best: u.best?.[0] ?? 0, wins: u.wins ?? 0, rank: rankName(u.cups ?? 0, true), cups: u.cups ?? 0, refs: (u.refs ?? []).filter((r) => users[r]?.ok).length,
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
