import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { sourceOf } from '../server/auth.ts';
import { Bot } from '../server/bot.ts';
import type { Stats } from '../server/bot.ts';
import { Dares } from '../server/dares.ts';
import { Rooms } from '../server/rooms.ts';
import { Store } from '../server/store.ts';
import { Tapes } from '../server/tapes.ts';
import { rng } from '../src/core/math.ts';
import { Climb, dailySeed } from '../src/game/climb.ts';
import { TAPE, pack, shoot, toShot, unpack } from '../src/game/tape.ts';
import type { Shot } from '../src/game/tape.ts';
import type { DareView } from '../src/net/protocol.ts';
import { HINTS } from './hints.ts';

const DAY = 86400_000, dirs: string[] = [], temp = () => { const d = mkdtempSync(join(tmpdir(), 'dares-')); dirs.push(d); return d; };
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });

/** A careless climb until death, as in tape.test.ts. */
function play(day: number, seed: number, dice: number) {
  const c = new Climb(day, seed), s = c.sim, r = rng(dice), shots: Shot[] = [];
  let wait = 40;
  for (; !s.dead && c.tick < 120 * 90; c.step(), s.events.length = 0) {
    if (--wait > 0) continue;
    const q = toShot(r() - 0.5 - s.x / 900, -0.4 - r(), 0.55 + r() * 0.45, c.tick);
    if (shoot(s, q)) shots.push(q);
    wait = s.at || s.cannon ? 30 + r() * 90 : 20 + r() * 30;
  }
  return { dead: s.dead, m: c.metres, end: c.tick, tape: pack({ kind: 'c', n: day, seed, end: c.tick, shots, rules: c.rules }) };
}
/** Different finished runs, all in one tower, the shortest first: every one of them is played again by the server. */
const RUNS = Array.from({ length: 60 }, (_, i) => play(0, 777, i + 1)).filter((q) => q.dead && q.m > 0).sort((a, b) => a.end - b.end), RUN = RUNS[0];
const until = (tape: string, end: number) => { const q = unpack(tape)!; return pack({ ...q, end, shots: q.shots.filter((s) => s.t <= end) }); };

function setup(dir = temp()) {
  const store = new Store(join(dir, 'db.json')), tapes = new Tapes(join(dir, 'tapes')), dares = new Dares(join(dir, 'dares'), store, tapes);
  ['Аня', 'Боря'].forEach((n, i) => store.touch(String(i + 1), n, 'ru'));
  let checks = 0;
  const check = tapes.check.bind(tapes);
  tapes.check = (t) => { checks++; return check(t); };
  return { dir, store, tapes, dares, files: () => readdirSync(join(dir, 'dares')), checks: () => checks };
}
const code = (c: string | number) => { assert.match(String(c), /^[A-HJ-NP-Z2-9]{8}$/); return String(c); };

test('a finished climb gets a code, and its height comes from the replay', async () => {
  const { store, dares, files } = setup(), c = code(await dares.create('1', RUN.tape));
  store.setLook('1', ['mint', 'crown', '']); store.touch('1', 'Анна', 'ru');
  assert.deepEqual(await dares.view(c, '2'), { t: RUN.tape, m: RUN.m, name: 'Анна', look: ['mint', 'crown', ''], me: false });
  assert.equal((await dares.view(c, '1') as DareView).me, true);
  assert.match(files()[0], new RegExp(`^${TAPE}-${c}-${store.keyOf('1')}-${RUN.m}-\\d+\\.txt$`));
  // The game goes on recording while the blob pops.
  code(await dares.create('2', until(RUN.tape, RUN.end + 115)));
  const d = Array.from({ length: 20 }, (_, i) => play(20810, dailySeed(20810), i + 1)).find((q) => q.dead && q.m > 0)!;
  code(await dares.create('2', d.tape));
});

test('junk, levels, foreign seeds and unfinished runs are refused', async () => {
  const { dares, files } = setup(), q = unpack(RUN.tape)!;
  const bad = {
    junk: 'junk', empty: '', level: HINTS[2], version: RUN.tape.replace(/^\d+/, '999'), seed: pack({ ...q, n: 20810 }),
    alive: until(RUN.tape, RUN.end - 60), 'almost dead': until(RUN.tape, RUN.end - 3), 'far beyond the death': until(RUN.tape, RUN.end + 400), idle: pack({ ...q, end: 600, shots: [] }),
  };
  for (const [why, t] of Object.entries(bad)) assert.equal(await dares.create('1', t), 400, why);
  assert.equal(await dares.create('99', RUN.tape), 400, 'an unknown player');
  assert.deepEqual(files(), []);
});

test('the same run keeps its code without another check, also after a restart', async () => {
  const { dir, store, dares, files, checks } = setup(), c = await dares.create('1', RUN.tape);
  assert.equal(await dares.create('1', RUN.tape), c);
  assert.deepEqual([files().length, checks()], [1, 1]);
  assert.notEqual(await dares.create('2', RUN.tape), c);
  store.flush();
  const next = setup(dir);
  assert.equal(await next.dares.create('1', RUN.tape), c);
  assert.equal((await next.dares.view(String(c), '') as DareView).m, RUN.m);
  assert.equal(next.checks(), 0);
});

test('one check per player at a time, and a full queue says so', async () => {
  const { dares, tapes } = setup(), first = dares.create('1', RUN.tape);
  assert.equal(await dares.create('1', RUNS[1].tape), 429);
  code(await first); code(await dares.create('1', RUNS[1].tape));
  Object.defineProperty(tapes, 'full', { value: true });
  assert.equal(await dares.create('2', RUN.tape), 429);
});

test('a player keeps twenty challenges, the oldest goes', async () => {
  const { dares, files } = setup(), now = Date.now(), all: string[] = [];
  assert.ok(RUNS.length > 21);
  const other = await dares.create('2', RUN.tape, now - 1000);
  for (let i = 0; i < 21; i++) all.push(code(await dares.create('1', RUNS[i].tape, now + i)));
  assert.equal(files().length, 21);
  assert.equal(await dares.view(all[0], ''), 404);
  for (const c of [all[1], all[20], String(other)]) assert.equal(typeof await dares.view(c, ''), 'object');
});

test('links live for sixty days; those of an older version say so until then', async () => {
  const { dir, store, dares } = setup(), now = Date.now(), key = store.keyOf('1'), c = String(await dares.create('1', RUN.tape, now));
  assert.equal(typeof await dares.view(c, '', now + 59 * DAY), 'object');
  assert.equal(await dares.view(c, '', now + 60 * DAY), 404);
  const put = (v: number, name: string, days: number) => writeFileSync(join(dir, 'dares', `${v}-${name}-${key}-50-${now - days * DAY}.txt`), 'x');
  put(TAPE - 1, 'AAAAAAAA', 59); put(TAPE - 1, 'BBBBBBBB', 61); put(TAPE, 'CCCCCCCC', 61);
  store.flush();
  const next = setup(dir);
  assert.deepEqual(next.files().map((f) => f.split('-')[1]).sort(), ['AAAAAAAA', c].sort());
  assert.deepEqual([await next.dares.view('AAAAAAAA', ''), await next.dares.view('BBBBBBBB', ''), await next.dares.view('../x', '')], [410, 404, 404]);
  next.dares.prune(now + 60 * DAY);
  assert.deepEqual(next.files(), []);
});

test('forgetting erases challenges, also one that is being checked', async () => {
  const { store, dares, files } = setup(), key = store.keyOf('1'), c = String(await dares.create('1', RUN.tape)), other = String(await dares.create('2', RUN.tape));
  const late = dares.create('1', RUNS[1].tape);
  await new Promise((r) => setImmediate(r));
  dares.forget(key); store.forget('1');
  // Even if the player opens the game again before the check is over.
  store.touch('1', 'Аня', 'ru');
  assert.equal(await late, 400);
  assert.deepEqual([await dares.view(c, ''), files().length, typeof await dares.view(other, '')], [404, 1, 'object']);
});

test('counters see strangers only and survive an old database', async () => {
  const dir = temp();
  writeFileSync(join(dir, 'db.json'), JSON.stringify({ users: {}, duels: 7, days: {}, log: {}, news: [], salt: 'aa' }));
  const { store, dares } = setup(dir), c = String(await dares.create('1', RUN.tape));
  await dares.create('1', RUN.tape);
  await dares.view(c, ''); await dares.view(c, '2'); await dares.view(c, '1'); await dares.view('ZZZZZZZZ', '2');
  dares.mark(c, '2', 'play'); dares.mark(c, '2', 'beat'); dares.mark(c, '1', 'beat'); dares.mark('ZZZZZZZZ', '2', 'play');
  assert.deepEqual([store.stats().duels, store.stats().dares], [7, { made: 1, open: 2, play: 1, beat: 1 }]);
  store.flush();
  assert.deepEqual(new Store(join(dir, 'db.json')).stats().dares, { made: 1, open: 2, play: 1, beat: 1 });
});

test('a newcomer from a challenge is a friend of its author', async () => {
  const { store, dares } = setup(), c = await dares.create('1', RUN.tape), rooms = new Rooms({ store, token: '', challenge: async () => true, author: (q) => dares.author(q) });
  assert.deepEqual([rooms.inviter(`c_${c}`), rooms.inviter('c_ZZZZZZZZ'), rooms.inviter('c_ABC234'), rooms.inviter(`r_${store.codeOf('2')}`), rooms.inviter('share')], ['1', '', '', '2', '']);
  store.touch('3', 'Вика', 'ru', sourceOf(`c_${c}`), rooms.inviter(`c_${c}`));
  assert.deepEqual([store.data.users['3'].by, store.data.users['3'].src, store.data.users['1'].refs], ['1', 'friend', ['3']]);
  assert.deepEqual(['c_ABCD2345', 'c_ABC234', 'c_ABCD23456', 'd_ABC234', 'r_ABC234', 'd_ABCD2345', 'share', ''].map((s) => sourceOf(s)), ['friend', 'app', 'app', 'friend', 'friend', 'app', 'share', 'app']);
});

test('the bot opens a challenge and reports the numbers when there are any', async () => {
  const was = globalThis.fetch, sent: { text: string; reply_markup: object }[] = [], seen: string[][] = [];
  globalThis.fetch = (async (_: string, o: { body: string }) => { sent.push(JSON.parse(o.body)); return { json: async () => ({ ok: true, result: {} }) }; }) as unknown as typeof fetch;
  try {
    const stats: Stats = { users: 1, fresh: 1, active: 1, duels: 0, sources: [] };
    const bot = new Bot('1:t', { touch: (...a) => { seen.push(a); }, admin: () => '5', setAdmin: () => {}, forget: async () => true, stats: async () => stats }, '');
    const say = (text: string, lang = 'ru') => bot.onMessage({ chat: { id: 5, type: 'private' }, from: { id: 5, first_name: 'Аня', language_code: lang }, text });
    await say('/start c_ABCD2345'); await say('/start c_ABCD2345', 'en');
    assert.deepEqual(seen[0].slice(3), ['friend', 'c_ABCD2345']);
    assert.match(sent[0].text, /Тебе бросили вызов/); assert.match(sent[1].text, /challenged/);
    assert.match(JSON.stringify(sent[0].reply_markup), /"Смотреть".*\?dare=ABCD2345"/);
    await say('/stats'); assert.doesNotMatch(sent.at(-1)!.text, /Вызовы|undefined/);
    stats.dares = { made: 5, open: 9, play: 4, beat: 1 };
    await say('/stats'); assert.match(sent.at(-1)!.text, /^Вызовы: отправлено 5, открыто 9, сыграно 4, побито 1$/m);
  } finally { globalThis.fetch = was; }
});

/* ───────────── the real server ───────────── */

const TOKEN = '1:test', KEY = 'agent-key';
function sign(id: number, name: string, start = '') {
  const p: Record<string, string> = { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id, first_name: name, language_code: 'ru' }), ...(start ? { start_param: start } : {}) };
  const key = createHmac('sha256', 'WebAppData').update(TOKEN).digest();
  return 'tma ' + new URLSearchParams({ ...p, hash: createHmac('sha256', key).update(Object.keys(p).sort().map((k) => `${k}=${p[k]}`).join('\n')).digest('hex') }).toString();
}
async function serve(dir: string, more: Record<string, string> = {}) {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address() as AddressInfo;
  probe.close(); await once(probe, 'close');
  const p = spawn(process.execPath, ['server/main.ts'], { env: { ...process.env, DARES: '', PORT: String(port), DATA_DIR: dir, BOT_TOKEN: TOKEN, AGENT_KEY: KEY, ...more }, stdio: ['ignore', 'pipe', 'inherit'] });
  await Promise.race([once(p.stdout, 'data'), once(p, 'exit').then(() => { throw new Error('the server has not started'); })]);
  const call = async (path: string, auth = '', body?: unknown) => {
    const r = await fetch(`http://127.0.0.1:${port}/api/stick${path}`, { headers: auth ? { Authorization: auth } : {}, ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }) });
    return { code: r.status, v: await r.json() };
  };
  return { call, stop: async () => { p.kill(); if (p.exitCode === null && p.signalCode === null) await once(p, 'exit'); } };
}

test('routes: share, open, mark, forget', async () => {
  const dir = temp();
  mkdirSync(join(dir, 'dares'));
  writeFileSync(join(dir, 'dares', `${TAPE - 1}-AAAAAAAA-${'0'.repeat(16)}-50-${Date.now()}.txt`), 'x');
  const { call, stop } = await serve(dir), a = sign(1, 'Аня'), bot = `Bearer ${KEY}`;
  try {
    assert.equal((await call('/dare', '', { t: RUN.tape })).code, 403);
    assert.equal((await call('/dare', a, { t: 'junk' })).code, 400);
    assert.equal((await call('/dare', a, { t: 'x'.repeat(25_000) })).code, 400);
    const made = await call('/dare', a, { t: RUN.tape }), c = code(made.v.c);
    assert.deepEqual(await call('/dare?c=' + c), { code: 200, v: { t: RUN.tape, m: RUN.m, name: 'Аня', look: ['drop', '', ''], me: false } });
    assert.equal((await call('/dare?c=' + c, a)).v.me, true);
    assert.deepEqual([(await call('/dare?c=AAAAAAAA')).code, (await call('/dare?c=ZZZZZZZZ')).code, (await call('/dare')).code, (await call('/dare?c=../db')).code], [410, 404, 404, 404]);
    const b = sign(2, 'Боря', `c_${c}`);
    await call('/visit', b, {});
    assert.deepEqual([(await call('/dare/mark', b, { c, e: 'play' })).code, (await call('/dare/mark', b, { c, e: 'beat' })).code, (await call('/dare/mark', a, { c, e: 'beat' })).code, (await call('/dare/mark', '', { c, e: 'beat' })).code, (await call('/dare/mark', b, { c, e: 'made' })).code], [200, 200, 200, 403, 400]);
    await call('/agent', bot, { op: 'touch', id: '3', name: 'Вика', lang: 'ru', src: 'friend', start: `c_${c}` });
    const s = (await call('/agent', bot, { op: 'stats' })).v;
    assert.deepEqual([s.dares, Object.fromEntries(s.sources)], [{ made: 1, open: 1, play: 1, beat: 1 }, { app: 1, friend: 2 }]);
    const own = (await call('/dare', b, { t: RUN.tape })).v.c;
    assert.equal((await call('/forget', a, {})).code, 200);
    // The database is written at once on /forget: both newcomers came by the author, whose record is gone now.
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(dir, 'db.json'), 'utf8')).users), ['2', '3']);
    assert.deepEqual([(await call('/dare?c=' + c)).code, (await call('/dare?c=' + own)).code], [404, 200]);
    await call('/agent', bot, { op: 'forget', id: '2' });
    assert.equal((await call('/dare?c=' + own)).code, 404);
    assert.equal(readdirSync(join(dir, 'dares')).length, 1);
  } finally { await stop(); }
});

test('the switch turns challenges off', async () => {
  const { call, stop } = await serve(temp(), { DARES: 'off' });
  try { assert.deepEqual([(await call('/dare?c=AAAAAAAA')).code, (await call('/dare', sign(1, 'A'), { t: RUN.tape })).code, (await call('/dare/mark', sign(1, 'A'), { c: 'A', e: 'play' })).code, (await call('/health')).code], [503, 503, 503, 200]); } finally { await stop(); }
});
