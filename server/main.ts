/**
 * Duel server. Listens on localhost only; the site backend forwards /api/stick/* here.
 * Transport: server-sent events down, small POST batches up. The hosting proxy cannot upgrade WebSockets.
 */
import { timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { BoardKind, ClientMsg, ServerMsg } from '../src/net/protocol.ts';
import { cleanName, sourceOf, verifyInit } from './auth.ts';
import { Board } from './board.ts';
import { Dares } from './dares.ts';
import { News } from './news.ts';
import { FriendNotices } from './friend-notices.ts';
import { Rooms } from './rooms.ts';
import { Stories } from './stories.ts';
import { Store } from './store.ts';
import { Tapes, isSlot } from './tapes.ts';

const env = process.env, dir = env.DATA_DIR ?? './data', port = Number(env.PORT ?? 8017), agentKey = env.AGENT_KEY ?? '';
const MAX_SESSIONS = 2000, RATE = 90, LINGER = 5000;
mkdirSync(dir, { recursive: true, mode: 0o700 });
const store = new Store(join(dir, 'db.json'));

/* ───────────── bot agent: runs elsewhere because this host cannot reach Telegram ───────────── */

let agent: ServerResponse | null = null, supportsAcceptance = false, seq = 0;
const pending = new Map<number, (ok: boolean) => void>();
/** Asks the bot to send something and resolves to whether Telegram has accepted it. */
function ask(m: object, ms: number): Promise<boolean> {
  if (!agent) return Promise.resolve(false);
  const n = ++seq;
  agent.write(`data: ${JSON.stringify({ n, ...m })}\n\n`);
  return new Promise((ok) => {
    const done = (v: boolean) => { clearTimeout(timer); pending.delete(n); ok(v); }, timer = setTimeout(() => done(false), ms);
    pending.set(n, done);
  });
}
const challenge = (to: string, from: string, code: string, waiting = false) => ask({ to, from, code, waiting, ru: store.data.users[to]?.lang === 'ru' }, 9000);
// Nobody waits for this one, so the bot may take its time with a bad connection.
const news = new News(store, (m) => ask({ news: m }, 120_000));
setInterval(() => void news.tick(!!agent), 3000);
const notices = new FriendNotices(store, (to, from, ru, note) => ask({ note, to, from, ru }, 120_000));
setInterval(() => void notices.tick(!!agent, Date.now(), !!agent && supportsAcceptance), 1000);
function isAgent(q: IncomingMessage) {
  const a = Buffer.from(q.headers.authorization ?? ''), b = Buffer.from('Bearer ' + agentKey);
  return !!agentKey && a.length === b.length && timingSafeEqual(a, b);
}

const stories = new Stories(), tapes = new Tapes(join(dir, 'tapes')), board = new Board(store, tapes), dares = new Dares(join(dir, 'dares'), store, tapes);
board.league.settle();
setInterval(() => board.league.settle(), 60_000);
const rooms = new Rooms({
  store, token: env.BOT_TOKEN ?? '', challenge, author: (code) => dares.author(code),
  note: (kind, to, name) => { const u = store.data.users[to]; if (u) void ask({ note: kind, to, from: name, ru: u.lang === 'ru' }, 60_000); },
});

/* ───────────── player sessions ───────────── */

interface Session { out: ServerResponse | null; queue: string[]; io: ReturnType<Rooms['accept']>; gone?: NodeJS.Timeout; budget: number }
const sessions = new Map<string, Session>();
function session(sid: string): Session | null {
  const old = sessions.get(sid);
  if (old) return old;
  if (sessions.size >= MAX_SESSIONS) return null;
  const s: Session = { out: null, queue: [], budget: RATE, io: null! };
  s.io = rooms.accept({
    send: (m: ServerMsg) => { const line = `data: ${JSON.stringify(m)}\n\n`; if (s.out) s.out.write(line); else if (s.queue.length < 200) s.queue.push(line); },
    close: () => setTimeout(() => end(sid), 500),
  });
  sessions.set(sid, s);
  linger(sid, s);
  return s;
}
function end(sid: string) {
  const s = sessions.get(sid);
  if (!s) return;
  sessions.delete(sid); clearTimeout(s.gone); s.io.close(); s.out?.end();
}
function linger(sid: string, s: Session) { clearTimeout(s.gone); s.gone = setTimeout(() => end(sid), LINGER); }

setInterval(() => { for (const s of sessions.values()) s.budget = RATE; }, 1000);
// Heartbeats keep proxies awake and reveal dead connections.
setInterval(() => { for (const s of sessions.values()) s.out?.write(':\n\n'); agent?.write(':\n\n'); }, 4000);

function stream(r: ServerResponse, onClose: () => void) {
  r.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
  r.write('retry: 700\n\n');
  r.socket?.setNoDelay(true);
  r.on('close', onClose); r.on('error', onClose);
}
/** The player behind `Authorization: tma <initData>`. */
const player = (q: IncomingMessage) => { const a = q.headers.authorization ?? ''; return a.startsWith('tma ') ? verifyInit(a.slice(4), env.BOT_TOKEN ?? '') : null; };
async function binary(q: IncomingMessage, limit: number): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const c of q) { size += (c as Buffer).length; if (size > limit) throw new Error('too large'); parts.push(c as Buffer); }
  return Buffer.concat(parts);
}
async function body(q: IncomingMessage, limit = 8192): Promise<unknown> {
  let s = '';
  for await (const c of q) { s += c; if (s.length > limit) throw new Error('too large'); }
  return JSON.parse(s);
}
const json = (r: ServerResponse, code: number, v: unknown = {}) => { r.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(v)); };

async function handle(q: IncomingMessage, r: ServerResponse) {
  const u = new URL(q.url ?? '/', 'http://x'), path = u.pathname.replace(/^\/api\/stick/, ''), post = q.method === 'POST';
  if (path === '/health') return json(r, 200, { ok: true, bot: !!agent, friendAccepted: !!agent && supportsAcceptance, ...rooms.size });

  if (path === '/agent') {
    if (!isAgent(q)) return json(r, 403);
    if (!post) {
      agent?.end(); agent = r;
      // Old agents only recognise incoming offers, not confirmations.
      supportsAcceptance = u.searchParams.get('accepted') === '1';
      return stream(r, () => { if (agent === r) agent = null; });
    }
    const m = await body(q) as { op: string; id: string; name: string; lang: string; src: string; start?: string; n: number; ok: boolean };
    if (m.op === 'admin' && /^\d{1,16}$/.test(String(m.id))) store.setAdmin(String(m.id));
    if (m.op === 'touch') store.touch(String(m.id), String(m.name), String(m.lang), String(m.src), rooms.inviter(String(m.start ?? '')));
    if (m.op === 'forget') { rooms.kick(String(m.id)); tapes.forget(store.keyOf(String(m.id))); dares.forget(store.keyOf(String(m.id))); store.forget(String(m.id)); }
    if (m.op === 'ack') pending.get(m.n)?.(!!m.ok);
    return json(r, 200, m.op === 'stats' ? store.stats() : {});
  }

  if (path === '/visit' && post) {
    const p = player(q);
    if (!p) return json(r, 403);
    store.touch(String(p.id), cleanName(p.first_name), p.language_code ?? 'en', sourceOf(p.start), rooms.inviter(p.start));
    // Older pages send no body at all.
    const m = await body(q).catch(() => null) as { plat?: unknown; open?: unknown; pr?: unknown } | null;
    store.report(String(p.id), { ...(m ?? {}), un: p.username ?? '' });
    return json(r, 200);
  }
  if (path === '/forget' && post) {
    const p = player(q);
    if (!p) return json(r, 403);
    const id = String(p.id);
    rooms.kick(id); stories.forget(id); tapes.forget(store.keyOf(id)); dares.forget(store.keyOf(id)); store.forget(id);
    return json(r, 200);
  }
  if (path === '/admin' && !post) {
    const p = player(q);
    if (!p || !store.data.admin || String(p.id) !== store.data.admin) return json(r, 403);
    return json(r, 200, store.admin((id) => rooms.isOnline(id)));
  }
  if (path === '/board' && !post) {
    const kind = u.searchParams.get('b') as BoardKind;
    if (!['day', 'week', 'climb', 'rank'].includes(kind)) return json(r, 400);
    return json(r, 200, board.view(kind, Number(u.searchParams.get('day')) || 0, String(player(q)?.id ?? ''), u.searchParams.has('f')));
  }
  if (path === '/profile' && !post) {
    const viewer = String(player(q)?.id ?? ''), key = u.searchParams.get('k') ?? '';
    const id = key === 'me' ? viewer : store.byKey(key);
    if (id && store.data.users[id]) return json(r, 200, { ...store.profile(id, viewer, rooms.isOnline(id)), ...(tapes.has(store.keyOf(id), 'c') ? { tp: true } : {}) });
    const ru = viewer ? store.data.users[viewer]?.lang === 'ru' : u.searchParams.get('lang') !== 'en';
    const bp = key && key !== 'me' ? rooms.botProfile(key, viewer, ru) : null;
    return bp ? json(r, 200, bp) : json(r, 404);
  }
  if (path === '/tape' && !post) {
    const k = u.searchParams.get('k') ?? '', slot = u.searchParams.get('s') ?? '', t = store.byKey(k) && isSlot(slot) ? await tapes.read(k, slot) : null;
    return t ? json(r, 200, { t }) : json(r, 404);
  }
  if (path === '/passes' && !post) return json(r, 200, board.passes(Math.floor(Number(u.searchParams.get('n')) || 0), String(player(q)?.id ?? '')));
  if (path === '/pass' && post) {
    const p = player(q);
    if (!p) return json(r, 403);
    const id = String(p.id), m = await body(q, 24_000) as { t?: unknown };
    store.touch(id, cleanName(p.first_name), p.language_code ?? 'en', sourceOf(p.start), rooms.inviter(p.start));
    const n = await board.pass(id, String(m?.t ?? ''));
    return n === null ? json(r, 400) : json(r, 200, board.passes(n, id));
  }
  // A switch for trouble: without an answer the game shares a plain link.
  if ((path === '/dare' || path === '/dare/mark') && env.DARES === 'off') return json(r, 503);
  if (path === '/dare' && !post) {
    const v = await dares.view(u.searchParams.get('c') ?? '', String(player(q)?.id ?? ''));
    return typeof v === 'number' ? json(r, v) : json(r, 200, v);
  }
  if (path === '/dare') {
    const p = player(q);
    if (!p) return json(r, 403);
    const id = String(p.id), m = await body(q, 24_000) as { t?: unknown };
    store.touch(id, cleanName(p.first_name), p.language_code ?? 'en', sourceOf(p.start), rooms.inviter(p.start));
    const c = await dares.create(id, String(m?.t ?? ''));
    return typeof c === 'number' ? json(r, c) : json(r, 200, { c });
  }
  if (path === '/dare/mark' && post) {
    const p = player(q);
    if (!p) return json(r, 403);
    const m = await body(q) as { c?: unknown; e?: unknown };
    if (m?.e !== 'play' && m?.e !== 'beat') return json(r, 400);
    dares.mark(String(m.c), String(p.id), m.e);
    return json(r, 200);
  }
  if ((path === '/run' || path === '/score') && post) {
    const p = player(q);
    if (!p) return json(r, 403);
    const id = String(p.id), m = await body(q, 24_000) as { day?: number; id?: string; m?: number; t?: string }, day = Math.floor(Number(m?.day) || 0);
    store.touch(id, cleanName(p.first_name), p.language_code ?? 'en', sourceOf(p.start), rooms.inviter(p.start));
    if (path === '/run') { const run = typeof m?.t === 'string' ? await board.reopen(id, day, m.t) : board.open(id, day); return run ? json(r, 200, { id: run }) : json(r, 400); }
    if (!board.submit(id, String(m?.id), Number(m?.m), Date.now(), typeof m?.t === 'string' ? m.t : '')) return json(r, 400);
    return json(r, 200, board.view(day ? 'day' : 'climb', day, id, false));
  }
  if (path === '/story' && post) {
    const p = player(q);
    if (!p) return json(r, 403);
    const id = stories.add(String(p.id), await binary(q, 600_000));
    return id ? json(r, 200, { id }) : json(r, 429);
  }
  if (path.startsWith('/story/') && !post) {
    const img = stories.get(path.slice(7).replace(/\.jpg$/, ''));
    if (!img) return json(r, 404);
    r.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': img.length }).end(img);
    return;
  }

  const sid = u.searchParams.get('sid') ?? '';
  if (!/^[a-f0-9]{32}$/.test(sid)) return json(r, 400);
  if (path === '/events' && !post) {
    const s = session(sid);
    if (!s) return json(r, 503);
    clearTimeout(s.gone); s.out?.end(); s.out = r;
    stream(r, () => { if (s.out === r) { s.out = null; linger(sid, s); } });
    for (const line of s.queue.splice(0)) r.write(line);
    return;
  }
  if (path === '/send' && post) {
    const list = await body(q), s = sessions.get(sid);
    if (!s) return json(r, 410);
    if (!Array.isArray(list)) return json(r, 400);
    for (const m of list as ClientMsg[]) { if (--s.budget < 0) break; if (m && typeof m === 'object') s.io.message(m); }
    return json(r, 200);
  }
  json(r, 404);
}

createServer((q, r) => { handle(q, r).catch((e: Error) => { console.error(e.message); if (!r.headersSent) json(r, 400); }); })
  .listen(port, '127.0.0.1', () => console.log('listening on', port));
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { store.flush(); process.exit(0); });
