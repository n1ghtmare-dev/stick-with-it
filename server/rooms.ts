/** Duel rooms. Clients simulate themselves; the server pairs them, relays and keeps the score. */
import { randomBytes, randomInt } from 'node:crypto';
import { COUNTDOWN, PROTOCOL, WINS } from '../src/net/protocol.ts';
import type { ClientMsg, Friend, PackedInput, Player, ServerMsg } from '../src/net/protocol.ts';
import { cleanName, sourceOf, verifyInit } from './auth.ts';
import type { Store } from './store.ts';

export interface Conn { send(m: ServerMsg): void; close(): void }
interface Client { conn: Conn; id: string; name: string; tg: boolean; skin: string; hat: string; room: Room | null; /** The app is minimised: time does not count. */ away?: boolean }
interface Seat { p: Player; c: Client | null; again: boolean; dead: number; m: number; gone?: NodeJS.Timeout }
interface Room { /** Friend invited by name; gets the challenge right inside the game. */ call?: string; code: string; seats: Seat[]; score: [number, number]; round: number; live: boolean; over: boolean; startAt: number; timer?: NodeJS.Timeout; at: number }
export interface Deps {
  store: Store; token: string;
  challenge(to: string, from: string, code: string, waiting?: boolean): Promise<boolean>;
  /** Overridable timings for tests, ms. */
  grace?: number; pause?: number; countdown?: number;
}

const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', ID = /^[a-z0-9_]{0,16}$/;
const num = (v: unknown, lim: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : 0);
const isGuest = (id: string) => id.startsWith('g');

export class Rooms {
  private rooms = new Map<string, Room>();
  private online = new Map<string, Set<Client>>();
  private asked = new Map<string, number>();
  /** When each online player's time was last written down. */
  private since = new Map<string, number>();
  private d: Deps;

  constructor(d: Deps) {
    this.d = d;
    setInterval(() => this.sweep(), 60000).unref();
  }
  /** Moves the seconds since the last call into the player's total. */
  private clock(id: string) {
    const now = Date.now(), t = this.since.get(id), set = this.online.get(id);
    if (t && set && [...set].some((c) => !c.away)) this.d.store.spend(id, Math.min(90, (now - t) / 1000));
    this.since.set(id, now);
  }
  isOnline(id: string) { return this.online.has(id); }
  /** Ends every session of a player who asked to be forgotten, so nothing writes the record back. */
  kick(id: string) {
    for (const c of [...(this.online.get(id) ?? [])]) { this.leave(c); c.conn.close(); }
    for (const r of this.rooms.values()) if (r.call === id) r.call = undefined;
  }
  private sweep() {
    const now = Date.now();
    for (const id of this.online.keys()) this.clock(id);
    for (const [k, r] of this.rooms) {
      if (r.live || now - r.at < 45 * 60000) continue;
      for (const s of r.seats) if (s.c) { s.c.room = null; s.c.conn.send({ t: 'err', e: 'gone' }); }
      this.rooms.delete(k);
      this.uncall(r);
    }
    for (const [k, t] of this.asked) if (now - t > 60000) this.asked.delete(k);
  }
  get size() { return { rooms: this.rooms.size, online: this.online.size }; }

  /** Wires one connection; returns its message and close handlers. */
  accept(conn: Conn) {
    let c: Client | null = null;
    return {
      message: (m: ClientMsg) => { if (m.t === 'hi') c ??= this.hello(conn, m); else if (c) this.on(c, m); },
      close: () => { if (c) this.drop(c); c = null; },
    };
  }

  private hello(conn: Conn, m: Extract<ClientMsg, { t: 'hi' }>): Client | null {
    // A page opened before an update would simulate a different fight: ask to reopen the game.
    if (m.v !== PROTOCOL) { conn.send({ t: 'err', e: 'auth' }); conn.close(); return null; }
    const u = m.init ? verifyInit(String(m.init), this.d.token) : null;
    if (m.init && !u) { conn.send({ t: 'err', e: 'auth' }); conn.close(); return null; }
    const guest = /^[a-z0-9]{8,24}$/.test(m.guest) ? m.guest : randomBytes(6).toString('hex');
    const id = u ? String(u.id) : 'g' + guest, name = u ? cleanName(u.first_name) : (m.lang === 'ru' ? 'Гость ' : 'Guest ') + guest.slice(0, 3);
    const c: Client = { conn, id, name, tg: !!u, skin: ID.test(m.skin) ? m.skin : 'drop', hat: ID.test(m.hat) ? m.hat : '', room: null };
    if (u) this.d.store.touch(id, name, u.language_code ?? 'en', sourceOf(u.start));
    if (!this.online.has(id)) { this.online.set(id, new Set()); this.since.set(id, Date.now()); }
    this.online.get(id)!.add(c);
    conn.send({ t: 'me', id, name, tg: c.tg, friends: this.friends(id) });
    this.tellFriends(id);
    if (m.room) this.join(c, String(m.room));
    for (const r of this.rooms.values()) if (r.call === id && r.seats[0]?.c) conn.send({ t: 'call', code: r.code, from: r.seats[0].p });
    return c;
  }
  private friends(id: string): Friend[] {
    const { users } = this.d.store.data;
    return Object.entries(users[id]?.friends ?? {}).filter(([f]) => users[f])
      .map(([f, [w, l]]) => ({ id: f, name: users[f].name, w, l, on: this.online.has(f) }))
      .sort((a, b) => +b.on - +a.on || b.w + b.l - a.w - a.l).slice(0, 100);
  }
  private push(id: string) { for (const c of this.online.get(id) ?? []) c.conn.send({ t: 'friends', friends: this.friends(id) }); }
  private tellFriends(id: string) { for (const f of Object.keys(this.d.store.data.users[id]?.friends ?? {})) this.push(f); }

  private on(c: Client, m: Exclude<ClientMsg, { t: 'hi' }>) {
    const r = c.room, i = r ? r.seats.findIndex((s) => s.c === c) : -1, me = r?.seats[i], peer = r?.seats[1 - i]?.c?.conn;
    switch (m.t) {
      case 'create': this.create(c); return;
      case 'join': this.join(c, String(m.code)); return;
      case 'leave': this.leave(c); return;
      case 'invite': this.invite(c, String(m.id)); return;
      case 'away': this.clock(c.id); c.away = !!m.on; return;
      case 'look': if (ID.test(m.skin) && ID.test(m.hat)) { c.skin = m.skin; c.hat = m.hat; } return;
      case 'decline': {
        const q = this.rooms.get(String(m.code));
        if (!q || q.call !== c.id) return;
        q.seats[0]?.c?.conn.send({ t: 'declined', late: !!m.late });
        // An unanswered call stays valid: the message in Telegram may still be opened.
        if (!m.late) this.uncall(q);
        return;
      }
      case 'unfriend': this.d.store.unfriend(c.id, String(m.id)); this.push(c.id); this.push(String(m.id)); return;
    }
    if (!r || !me) return;
    switch (m.t) {
      case 'again':
        if (!r.over) break;
        me.again = true;
        peer?.send({ t: 'again' });
        if (r.seats.length === 2 && r.seats.every((s) => s.again && s.c)) { r.score = [0, 0]; r.round = 0; this.go(r); }
        break;
      case 'dead':
        if (r.live && m.round === r.round && Date.now() >= r.startAt && !me.dead) { me.dead = Math.max(1, num(m.k, 1e6)); me.m = Math.round(Math.max(0, num(m.m, 99999))); this.judge(r); }
        break;
      case 'n': {
        if (!r.live || m.r !== r.round || !Array.isArray(m.q) || !Array.isArray(m.s)) break;
        if (!me.dead) me.m = Math.round(Math.max(0, num(m.m, 99999)));
        peer?.send({
          t: 'n', r: m.r, k: num(m.k, 1e6), a: num(m.a, 1e5), f: num(m.f, 1e5), l: num(m.l, 1e4), m: me.m,
          q: m.q.slice(0, 40).map((q) => Array.from({ length: 5 }, (_, k) => num(q?.[k], 1e6)) as PackedInput), s: m.s.slice(0, 8).map((v) => num(v, 1e7)),
        });
        break;
      }
      case 'emo': peer?.send({ t: 'emo', e: Math.floor(Math.abs(num(m.e, 5))) }); break;
    }
  }

  private create(c: Client): Room {
    this.leave(c);
    let code: string;
    do code = Array.from({ length: 6 }, () => ABC[randomInt(ABC.length)]).join(''); while (this.rooms.has(code));
    const r: Room = { code, seats: [], score: [0, 0], round: 0, live: false, over: false, startAt: 0, at: Date.now() };
    this.rooms.set(code, r);
    this.sit(c, r);
    return r;
  }
  private player(c: Client): Player { return { id: c.id, name: c.name, skin: c.skin, hat: c.hat }; }
  private sit(c: Client, r: Room) {
    r.seats.push({ p: this.player(c), c, again: false, dead: 0, m: 0 });
    c.room = r; r.at = Date.now();
    this.announce(r);
  }
  private announce(r: Room) { r.seats.forEach((s, i) => s.c?.conn.send({ t: 'room', code: r.code, you: i, players: r.seats.map((q) => q.p) })); }

  private join(c: Client, code: string) {
    const r = this.rooms.get(code);
    if (!r) { c.conn.send({ t: 'err', e: 'gone' }); return; }
    if (c.room === r) return;
    const mine = r.seats.find((s) => s.p.id === c.id);
    if (!mine && r.seats.length >= 2) { c.conn.send({ t: 'err', e: 'full' }); return; }
    this.leave(c);
    if (mine) {
      // Same person on a new connection: take the seat back.
      if (mine.c) mine.c.room = null;
      clearTimeout(mine.gone);
      mine.c = c; mine.p = this.player(c); c.room = r;
      this.announce(r);
    } else {
      const o = r.seats[0];
      this.sit(c, r);
      this.uncall(r);
      if (c.tg && !isGuest(o.p.id)) { this.d.store.befriend(c.id, o.p.id); this.push(c.id); this.push(o.p.id); }
      if (!o.c && !isGuest(o.p.id)) void this.d.challenge(o.p.id, c.name, r.code, true);
    }
    if (r.seats.length === 2 && r.seats.every((s) => s.c) && !r.live && !r.over && !r.timer) this.go(r);
  }

  private go(r: Room) {
    const ms = this.d.countdown ?? COUNTDOWN;
    clearTimeout(r.timer); r.timer = undefined;
    r.round++; r.live = true; r.over = false; r.at = Date.now(); r.startAt = r.at + ms;
    for (const s of r.seats) { s.dead = 0; s.m = 0; s.again = false; }
    const m: ServerMsg = { t: 'go', seed: randomInt(1e9), round: r.round, ms, score: r.score };
    for (const s of r.seats) s.c?.conn.send(m);
  }

  /** Deaths are compared by the shared match clock, not by whose message was faster. */
  private judge(r: Room) {
    if (r.timer) return;
    r.timer = setTimeout(() => {
      const [a, b] = r.seats;
      const w = !a.dead ? 0 : !b.dead ? 1 : a.dead !== b.dead ? +(b.dead > a.dead) : +(b.m > a.m);
      this.finish(r, w);
    }, 400);
  }
  private finish(r: Room, w: number, forfeit = false) {
    if (!r.live) return;
    clearTimeout(r.timer); r.timer = undefined;
    r.live = false; r.at = Date.now();
    r.score[w] = forfeit ? WINS : r.score[w] + 1;
    r.over = r.score[w] >= WINS;
    for (const s of r.seats) s.c?.conn.send({ t: 'end', winner: w, score: r.score, m: [r.seats[0].m, r.seats[1].m], over: r.over });
    if (r.over) { this.d.store.result(r.seats[w].p.id, r.seats[1 - w].p.id); for (const s of r.seats) this.push(s.p.id); }
    else r.timer = setTimeout(() => this.go(r), this.d.pause ?? 3200);
  }

  private invite(c: Client, id: string) {
    const key = c.id + '>' + id, now = Date.now();
    if (!this.d.store.data.users[c.id]?.friends[id]) return;
    if (now - (this.asked.get(key) ?? 0) < 20000) { c.conn.send({ t: 'err', e: 'wait' }); return; }
    this.asked.set(key, now);
    const r = this.create(c), here = [...(this.online.get(id) ?? [])], busy = here.length > 0 && here.every((q) => q.room?.live);
    r.call = id;
    for (const q of here) q.conn.send({ t: 'call', code: r.code, from: this.player(c) });
    void this.d.challenge(id, c.name, r.code).then((ok) => c.conn.send({ t: 'invited', ok, live: here.length > 0, busy }));
  }
  /** Takes the challenge off the friend's screens once it is answered or withdrawn. */
  private uncall(r: Room) {
    if (!r.call) return;
    for (const c of this.online.get(r.call) ?? []) if (c.room !== r) c.conn.send({ t: 'uncall', code: r.code });
    r.call = undefined;
  }

  private leave(c: Client) {
    const r = c.room, i = r ? r.seats.findIndex((s) => s.c === c) : -1;
    if (!r || i < 0) { c.room = null; return; }
    if (r.live && r.seats.length === 2) this.finish(r, 1 - i, true);
    clearTimeout(r.timer);
    r.seats[1 - i]?.c?.conn.send({ t: 'left' });
    for (const s of r.seats) { clearTimeout(s.gone); if (s.c) s.c.room = null; }
    this.rooms.delete(r.code);
    this.uncall(r);
  }

  /** Connection lost. The seat is kept for a while: phones nap while the chat picker is open. */
  private drop(c: Client) {
    const set = this.online.get(c.id);
    this.clock(c.id);
    set?.delete(c);
    if (set && !set.size) { this.online.delete(c.id); this.since.delete(c.id); this.tellFriends(c.id); }
    const r = c.room, s = r?.seats.find((q) => q.c === c);
    if (!r || !s) return;
    s.c = null;
    if (r.seats.length === 2) s.gone = setTimeout(() => { s.c = c; this.leave(c); }, this.d.grace ?? 9000);
  }
}
