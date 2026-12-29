/** Duel rooms. Clients simulate themselves; the server pairs them, relays and keeps the score. */
import { randomBytes, randomInt } from 'node:crypto';
import { COUNTDOWN, MEETING, PROTOCOL, WINS, drowned } from '../src/net/protocol.ts';
import type { ClientMsg, Friend, PackedInput, Player, Profile, ServerMsg } from '../src/net/protocol.ts';
import { setOf } from '../src/ui/emotes.ts';
import { cleanName, sourceOf, verifyInit } from './auth.ts';
import { newCode } from './store.ts';
import type { Store } from './store.ts';
import { BotRound, botEntry, botProfile, opponent, roster } from './rivals.ts';

export interface Conn { send(m: ServerMsg): void; close(): void }
interface Client { conn: Conn; id: string; name: string; tg: boolean; skin: string; hat: string; trail: string; room: Room | null; /** Last rival, may be offered friendship. */ last?: string; /** The app is minimised: time does not count. */ away?: boolean; /** Offers of friendship made in this visit. */ offers?: number; ru: boolean }
interface Seat { p: Player; c: Client | null; again: boolean; dead: number; m: number; /** When the phone was last heard in this round. */ heard: number; gone?: NodeJS.Timeout }
interface Room { /** A random duel: cups are at stake, Telegram ids stay hidden. */ rnd?: boolean; met?: boolean; played?: boolean; /** Friend invited by name; gets the challenge right inside the game. */ call?: string; code: string; seats: Seat[]; score: [number, number]; round: number; live: boolean; over: boolean; startAt: number; /** Countdown of the round, ms. */ ms: number; timer?: NodeJS.Timeout; at: number }
export type Note = 'ref' | 'seek';
export interface Deps {
  store: Store; token: string;
  challenge(to: string, from: string, code: string, waiting?: boolean): Promise<boolean>;
  /** Best effort messages. Friendship offers are queued in the store. */
  note?(kind: Note, to: string, name: string): void;
  /** Who has sent the challenge with this code. */
  author?(code: string): string;
  /** Overridable timings for tests, ms. */
  grace?: number; pause?: number; countdown?: number;
}

const ID = /^[a-z0-9_]{0,16}$/;
const num = (v: unknown, lim: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : 0);
const isGuest = (id: string) => id.startsWith('g');

export class Rooms {
  private rooms = new Map<string, Room>();
  private online = new Map<string, Set<Client>>();
  private asked = new Map<string, number>();
  /** When each online player's time was last written down. */
  private since = new Map<string, number>();
  private d: Deps;
  /** Players looking for a random rival, longest wait first. */
  private queue: { c: Client; at: number; rung?: boolean; fallback?: number }[] = [];
  private simulations = new Map<Room, BotRound>();
  /** Opaque profile key → bot skin for profile lookups and friend offers. */
  private botKeys = new Map<string, string>();
  /** Remembered matched cups per viewer/bot so a rival's profile matches the duel. */
  private botCups = new Map<string, number>();
  /** Friend offers sent to bots in this server run. */
  private botAsked = new Set<string>();
  /** Rated matches of the same two people within a day: friends should not pump cups. */
  private pairs = new Map<string, { n: number; at: number }>();
  private told = 0;

  constructor(d: Deps) {
    this.d = d;
    for (const entry of roster) this.botKeys.set(d.store.keyOf('bot-' + entry[2]), entry[2]);
    d.store.onRef = (host, id) => {
      const on = this.online.get(host);
      if (on) for (const c of on) this.me(c); else d.note?.('ref', host, d.store.data.users[id]?.name ?? '');
    };
    setInterval(() => this.match(), 500).unref();
    setInterval(() => this.sweep(), 60000).unref();
  }
  /** Builds a full player-like profile for a bot key, or null when the key is not a bot. */
  botProfile(key: string, viewer: string, ru: boolean): Profile | null {
    const skin = this.botKeys.get(key);
    if (!skin) return null;
    const cups = (viewer ? this.botCups.get(`${viewer}:${skin}`) : undefined) ?? this.botCups.get(`:${skin}`);
    const vs = viewer ? this.d.store.data.users[viewer]?.rivals?.[skin] : undefined;
    const sent = !!viewer && this.botAsked.has(`${viewer}:${skin}`);
    return botProfile(skin, key, ru, cups, (c) => this.d.store.placeOf(c), vs, sent);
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
    for (const [k, p] of this.pairs) if (now - p.at > 86400_000) this.pairs.delete(k);
    for (const [k, t] of this.asked) if (now - t > 60000) this.asked.delete(k);
  }
  get size() { return { rooms: this.rooms.size, online: this.online.size, seek: this.queue.length }; }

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
    const c: Client = { conn, id, name, tg: !!u, ru: m.lang === 'ru', skin: ID.test(m.skin) ? m.skin : 'drop', hat: ID.test(m.hat) ? m.hat : '', trail: ID.test(m.trail) ? m.trail : '', room: null };
    if (u) this.d.store.touch(id, name, u.language_code ?? 'en', sourceOf(u.start), this.inviter(u.start));
    if (u) this.d.store.setLook(id, [c.skin, c.hat, c.trail]);
    if (!this.online.has(id)) { this.online.set(id, new Set()); this.since.set(id, Date.now()); }
    this.online.get(id)!.add(c);
    this.me(c);
    if (this.queue.length) conn.send({ t: 'seek', n: this.seekers(id) });
    this.tellFriends(id);
    if (m.room) this.join(c, String(m.room));
    for (const r of this.rooms.values()) if (r.call === id && r.seats[0]?.c) conn.send({ t: 'call', code: r.code, from: r.seats[0].p });
    return c;
  }
  /** Who sent this link: a personal one, an invitation to a duel or a challenge. */
  inviter(start = ''): string {
    if (/^c_[A-Z0-9]{8}$/.test(start)) return this.d.author?.(start.slice(2)) ?? '';
    const m = /^([dr])_([A-Z0-9]{6})$/.exec(start);
    if (!m) return '';
    if (m[1] === 'r') return this.d.store.byCode(m[2]);
    const id = this.rooms.get(m[2])?.seats[0]?.p.id ?? '';
    return isGuest(id) ? '' : id;
  }
  private me(c: Client) {
    const { store } = this.d, u = store.data.users[c.id];
    c.conn.send({ t: 'me', id: c.id, name: c.name, tg: c.tg, friends: this.friends(c.id), asks: store.asks(c.id), cups: u?.cups ?? 0, peak: u?.peak ?? 0, bell: !!u?.bell, refs: c.tg ? store.refs(c.id) : { code: '', by: '', list: [] }, ...(u?.won ? { won: u.won } : {}) });
  }
  private friends(id: string): Friend[] {
    const { users } = this.d.store.data;
    return Object.entries(users[id]?.friends ?? {}).filter(([f]) => users[f])
      .map(([f, [w, l]]) => ({ k: this.d.store.keyOf(f), look: this.d.store.lookOf(f), id: f, name: users[f].name, w, l, on: this.online.has(f), cups: users[f].cups ?? 0 }))
      .sort((a, b) => +b.on - +a.on || b.w + b.l - a.w - a.l).slice(0, 100);
  }
  private push(id: string) { for (const c of this.online.get(id) ?? []) c.conn.send({ t: 'friends', friends: this.friends(id), asks: this.d.store.asks(id) }); }
  private tellFriends(id: string) { for (const f of Object.keys(this.d.store.data.users[id]?.friends ?? {})) this.push(f); }

  private on(c: Client, m: Exclude<ClientMsg, { t: 'hi' }>) {
    const r = c.room, i = r ? r.seats.findIndex((s) => s.c === c) : -1, me = r?.seats[i], peer = r?.seats[1 - i]?.c?.conn;
    switch (m.t) {
      case 'create': this.unseek(c); this.create(c); return;
      case 'join': this.unseek(c); this.join(c, String(m.code)); return;
      case 'leave': this.unseek(c); this.leave(c); return;
      case 'seek': if (m.on) this.seek(c, m.bots !== false); else this.unseek(c); return;
      case 'pal': this.pal(c, typeof m.k === 'string' ? m.k : ''); return;
      case 'answer': {
        const f = this.d.store.answer(c.id, String(m.k), !!m.yes);
        if (f) this.united(c.id, f); else this.push(c.id);
        return;
      }
      case 'bell': if (c.tg) this.d.store.setBell(c.id, !!m.on); return;
      case 'invite': this.invite(c, String(m.id)); return;
      case 'away': this.clock(c.id); c.away = !!m.on; if (!c.away) this.match(); return;
      case 'look': if (ID.test(m.skin) && ID.test(m.hat)) { c.skin = m.skin; c.hat = m.hat; c.trail = ID.test(m.trail) ? m.trail : ''; if (c.tg) this.d.store.setLook(c.id, [c.skin, c.hat, c.trail]); } return;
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
        if (r.seats.length === 2 && r.seats.every((s) => s.p.bot || (s.again && s.c))) { r.score = [0, 0]; r.round = 0; this.go(r); }
        break;
      case 'dead':
        if (this.simulations.has(r)) break;
        if (r.live && m.round === r.round && Date.now() >= r.startAt && !me.dead) { me.dead = Math.max(1, num(m.k, 1e6)); me.m = Math.round(Math.max(0, num(m.m, 99999))); this.judge(r); }
        break;
      case 'n': {
        if (!r.live || m.r !== r.round || !Array.isArray(m.q) || !Array.isArray(m.s)) break;
        me.heard = Date.now();
        if (!me.dead) me.m = Math.round(Math.max(0, num(m.m, 99999)));
        const packet: Extract<ClientMsg, { t: 'n' }> = {
          t: 'n', r: m.r, k: num(m.k, 1e6), a: num(m.a, 1e5), f: num(m.f, 1e5), l: num(m.l, 1e4), m: me.m,
          q: m.q.slice(0, 40).map((q) => Array.from({ length: 5 }, (_, k) => num(q?.[k], 1e6)) as PackedInput), s: m.s.slice(0, 8).map((v) => num(v, 1e7)),
        };
        const bot = this.simulations.get(r);
        if (bot) bot.receive(packet); else peer?.send(packet);
        break;
      }
      case 'emo': {
        const e = Math.floor(Math.abs(num(m.e, 63)));
        if (peer) peer.send({ t: 'emo', e });
        else if (r.seats[1 - i]?.p.bot && Math.random() < 0.55) {
          setTimeout(() => {
            if (c.room !== r || r.live) return;
            const set = setOf(Date.now());
            c.conn.send({ t: 'emo', e: set[randomInt(set.length)] });
          }, randomInt(700, 1500)).unref();
        }
        break;
      }
    }
  }

  private open(): Room {
    let code: string;
    do code = newCode(); while (this.rooms.has(code));
    const r: Room = { code, seats: [], score: [0, 0], round: 0, live: false, over: false, startAt: 0, ms: 0, at: Date.now() };
    this.rooms.set(code, r);
    return r;
  }
  private create(c: Client): Room {
    this.leave(c);
    const r = this.open();
    this.sit(c, r);
    return r;
  }
  private player(c: Client): Player { return { id: c.id, ...(c.tg ? { k: this.d.store.keyOf(c.id) } : {}), name: c.name, skin: c.skin, hat: c.hat, trail: c.trail, cups: this.d.store.data.users[c.id]?.cups ?? 0, tg: c.tg }; }
  private sit(c: Client, r: Room) {
    r.seats.push({ p: this.player(c), c, again: false, dead: 0, m: 0, heard: 0 });
    c.room = r; r.at = Date.now();
    this.announce(r);
  }
  private announce(r: Room) {
    r.seats.forEach((s, i) => {
      const o = r.seats[1 - i]?.p, fr = !!o && !!this.d.store.data.users[s.p.id]?.friends[o.id];
      s.c?.conn.send({
        t: 'room', code: r.code, you: i,
        players: r.seats.map((q, k) => {
          const { bot: _, ...pub } = q.p;
          return r.rnd && k !== i ? { ...pub, id: '' } : pub;
        }),
        ...(r.rnd ? { rnd: true } : {}), ...(fr ? { fr } : {}),
      });
    });
  }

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
    const ms = this.d.countdown ?? (r.rnd && !r.met ? MEETING : COUNTDOWN), [a, b] = r.seats;
    r.met = true;
    // Cups may have changed since the last match.
    for (const s of r.seats) if (!s.p.bot) s.p.cups = this.d.store.data.users[s.p.id]?.cups ?? 0;
    if (a.c) a.c.last = b.p.id; if (b.c) b.c.last = a.p.id;
    clearTimeout(r.timer); r.timer = undefined;
    r.round++; r.live = true; r.over = false; r.at = Date.now(); r.startAt = r.at + ms; r.ms = ms;
    for (const s of r.seats) { s.heard = r.startAt; s.dead = 0; s.m = 0; s.again = false; }
    const m: ServerMsg = { t: 'go', seed: randomInt(1e9), round: r.round, ms, score: r.score };
    for (const s of r.seats) s.c?.conn.send(m);
    if (b.p.bot) {
      if (r.round === 1) r.played = false;
      const bot = new BotRound(m.seed, ms, b.p.bot.style, b.p.cups ?? 0);
      this.simulations.set(r, bot);
      r.timer = setInterval(() => {
        const state = bot.advance(Date.now() - r.at, r.round);
        if (state.packet) a.c?.conn.send(state.packet);
        [a.m, b.m] = state.metres;
        if (state.winner !== null) {
          r.played ||= state.played;
          this.finish(r, state.winner);
        }
      }, 32);
    }
  }

  /** Deaths are compared by the shared match clock, not by whose message was faster. */
  private judge(r: Room) {
    if (r.timer) return;
    r.timer = setTimeout(() => {
      const [a, b] = r.seats;
      // A phone that went silent cannot report its own end, but the goo is the same for both.
      const now = Date.now(), gone = (s: Seat, o: Seat) => !s.dead && o.dead > 0 && now - s.heard > 1500 && (s.m <= o.m || drowned(s.m, o.dead / 120 - r.ms / 1000));
      const w = gone(a, b) ? 1 : gone(b, a) ? 0 : !a.dead ? 0 : !b.dead ? 1 : a.dead !== b.dead ? +(b.dead > a.dead) : +(b.m > a.m);
      this.finish(r, w);
    }, 400);
  }
  private finish(r: Room, w: number, quit?: 'left' | 'lost') {
    if (!r.live) return;
    this.simulations.delete(r);
    clearTimeout(r.timer); r.timer = undefined;
    r.live = false; r.at = Date.now();
    r.score[w] = quit ? WINS : r.score[w] + 1;
    r.over = r.score[w] >= WINS;
    const cups = r.over && r.rnd ? this.rate(r, w) : null;
    for (const s of r.seats) s.c?.conn.send({ t: 'end', winner: w, score: r.score, m: [r.seats[0].m, r.seats[1].m], over: r.over, ...(quit ? { quit } : {}), ...cups });
    if (r.over) {
      if (r.seats[1].p.bot) r.seats[1].p.bot.vs[w]++;
      this.d.store.result(r.seats[w].p.id, r.seats[1 - w].p.id);
      for (const s of r.seats) this.push(s.p.id);
    }
    else r.timer = setTimeout(() => this.go(r), this.d.pause ?? 3200);
  }

  /* ───────────── random rivals ───────────── */

  private seek(c: Client, bots: boolean) {
    // A repeated request may arrive when the rival has already been found: it must not end the fight.
    if (c.room?.rnd && !c.room.over) return;
    const current = this.queue.find(q => q.c === c);
    if (current) {
      current.fallback = bots ? current.fallback ?? Date.now() + randomInt(2000, 3501) : undefined;
      return;
    }
    this.leave(c);
    this.queue.push({ c, at: Date.now(), fallback: bots ? Date.now() + randomInt(2000, 3501) : undefined });
    this.match();
    this.spread();
  }
  private unseek(c: Client) {
    const n = this.queue.length;
    this.queue = this.queue.filter((q) => q.c !== c);
    if (this.queue.length !== n) this.spread();
  }
  private seekers(id: string) { return new Set(this.queue.map((q) => q.c.id).filter((q) => q !== id)).size; }
  /** Tells everyone who is not fighting that somebody is looking for a rival. */
  private spread() {
    if (this.told) return;
    this.told = setTimeout(() => {
      this.told = 0;
      for (const [id, set] of this.online) for (const c of set) if (!c.room?.live) c.conn.send({ t: 'seek', n: this.seekers(id) });
    }, 250) as unknown as number;
  }
  /** Pairs the closest cups; the longer the wait, the less picky it gets. */
  private match() {
    const now = Date.now(), cups = (c: Client) => this.d.store.data.users[c.id]?.cups ?? 0;
    for (const a of [...this.queue]) {
      if (a.c.away || !this.queue.includes(a)) continue;
      let best: typeof a | null = null, least = Infinity;
      for (const b of this.queue) {
        if (b.c.id === a.c.id || b.c.away) continue;
        const gap = Math.abs(cups(a.c) - cups(b.c)), wait = (now - Math.min(a.at, b.at)) / 1000;
        if (gap > 200 + wait * 60) continue;
        // A new face is better than the same rival again.
        const cost = gap + (a.c.last === b.c.id ? 300 : 0);
        if (cost < least) { least = cost; best = b; }
      }
      if (best) this.pair(a.c, best.c);
      else if (!a.fallback && !a.rung && now - a.at > 5000) {
        a.rung = true;
        // Nobody around: call those who asked for it, but let people sleep.
        const hour = new Date(now + 3 * 3600_000).getUTCHours();
        if (hour >= 10 && hour < 23) for (const id of this.d.store.ringers(now, (q) => q === a.c.id || this.online.has(q))) this.d.note?.('seek', id, a.c.name);
      }
    }
    // Finish matching people first. A private room or an older app never gets a bot.
    for (const { c, fallback } of [...this.queue]) {
      if (!fallback || now < fallback || c.away || this.simulations.size >= 32) continue;
      this.unseek(c);
      const r = this.open(), p = this.player(c);
      r.rnd = true;
      c.room = r;
      const bot = opponent(c.ru, cups(c), c.last, this.d.store.data.users[c.id]?.rivals, (id) => this.d.store.keyOf(id));
      this.botCups.set(`${c.id}:${bot.skin}`, bot.cups ?? 0);
      this.botCups.set(`:${bot.skin}`, bot.cups ?? 0);
      r.seats = [{ p, c, again: false, dead: 0, m: 0, heard: 0 },
        { p: bot, c: null, again: false, dead: 0, m: 0, heard: 0 }];
      this.announce(r);
      this.go(r);
    }
  }
  private pair(a: Client, b: Client) {
    this.queue = this.queue.filter((q) => q.c !== a && q.c !== b);
    const r = this.open();
    r.rnd = true;
    for (const c of [a, b]) { r.seats.push({ p: this.player(c), c, again: false, dead: 0, m: 0, heard: 0 }); c.room = r; }
    this.announce(r);
    this.go(r);
    this.spread();
  }
  private rate(r: Room, w: number): { cups: [number, number]; diff: [number, number] } | null {
    const [a, b] = r.seats.map((s) => s.p.id), key = [a, b].sort().join('|'), now = Date.now(), p = this.pairs.get(key) ?? { n: 0, at: now };
    if (isGuest(a) || isGuest(b)) return null;
    const rival = r.seats[1].p;
    if (rival.bot) {
      const d = this.d.store.rateBot(a, rival.skin, w === 0, !!r.played);
      return d ? { cups: [d.cups, rival.cups ?? 0], diff: [d.diff, 0] } : null;
    }
    if (now - p.at > 86400_000) { p.n = 0; p.at = now; }
    p.n++; this.pairs.set(key, p);
    const d = p.n > 8 ? { won: 0, lost: 0 } : this.d.store.rate(r.seats[w].p.id, r.seats[1 - w].p.id);
    if (!d) return null;
    const { users } = this.d.store.data;
    return { cups: [users[a]?.cups ?? 0, users[b]?.cups ?? 0], diff: w ? [d.lost, d.won] : [d.won, d.lost] };
  }

  /* ───────────── friendship ───────────── */

  /** To the last rival, or to anyone by the key from the profile. */
  private pal(c: Client, key: string) {
    const { store } = this.d, botSkin = key ? this.botKeys.get(key) : (c.last?.startsWith('bot-') ? c.last.slice(4) : undefined);
    if (botSkin) {
      if (!c.tg) return;
      const entry = botEntry(botSkin);
      if (!entry) return;
      this.botAsked.add(`${c.id}:${botSkin}`);
      c.conn.send({ t: 'pal', s: 'sent', name: c.ru ? entry[0] : entry[1], rival: c.last === 'bot-' + botSkin });
      return;
    }
    const to = key ? store.byKey(key) : c.last ?? '', users = store.data.users;
    if (!c.tg || !to || to === c.id || isGuest(to) || !users[to] || users[c.id]?.friends[to]) return;
    // Both want it: no questions left.
    if (users[c.id]?.asks?.[to]) { store.answer(c.id, store.keyOf(to), true); this.united(c.id, to); return; }
    // From the leaderboard one could write to everybody: a few offers a visit are enough.
    if (key && (c.offers = (c.offers ?? 0) + 1) > 10) { c.conn.send({ t: 'err', e: 'wait' }); return; }
    const fresh = store.ask(c.id, to), here = this.online.get(to);
    c.conn.send({ t: 'pal', s: 'sent', name: users[to].name, rival: c.last === to });
    if (!fresh) return;
    this.push(to);
    for (const q of here ?? []) q.conn.send({ t: 'pal', s: 'wants', name: c.name, rival: q.last === c.id });
  }
  private united(a: string, b: string) {
    const { users } = this.d.store.data;
    for (const [x, y] of [[a, b], [b, a]]) {
      this.push(x);
      for (const c of this.online.get(x) ?? []) c.conn.send({ t: 'pal', s: 'both', name: users[y]?.name ?? '', rival: c.last === y });
    }
  }

  private invite(c: Client, id: string) {
    const key = c.id + '>' + id, now = Date.now();
    if (!this.d.store.data.users[c.id]?.friends[id]) return;
    if (now - (this.asked.get(key) ?? 0) < 20000) { c.conn.send({ t: 'err', e: 'wait' }); return; }
    this.asked.set(key, now);
    this.unseek(c);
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

  private leave(c: Client, quit: 'left' | 'lost' = 'left') {
    const r = c.room, i = r ? r.seats.findIndex((s) => s.c === c) : -1;
    if (!r || i < 0) { c.room = null; return; }
    // Walking out between rounds is a defeat too, otherwise the loser of the first round would just leave.
    if (r.seats.length === 2 && r.round > 0 && !r.over) { r.live = true; this.finish(r, 1 - i, quit); }
    clearTimeout(r.timer);
    r.seats[1 - i]?.c?.conn.send({ t: 'left' });
    for (const s of r.seats) { clearTimeout(s.gone); if (s.c) s.c.room = null; }
    this.rooms.delete(r.code);
    this.uncall(r);
  }

  /** Connection lost. The seat is kept for a while: phones nap while the chat picker is open. */
  private drop(c: Client) {
    const set = this.online.get(c.id);
    this.unseek(c);
    this.clock(c.id);
    set?.delete(c);
    if (set && !set.size) { this.online.delete(c.id); this.since.delete(c.id); this.tellFriends(c.id); }
    const r = c.room, s = r?.seats.find((q) => q.c === c);
    if (!r || !s) return;
    s.c = null;
    if (r.seats.length === 2) s.gone = setTimeout(() => { s.c = c; this.leave(c, 'lost'); }, this.d.grace ?? 9000);
  }
}
