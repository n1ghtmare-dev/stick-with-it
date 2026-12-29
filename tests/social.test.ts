import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Rooms } from '../server/rooms.ts';
import { BotRound, opponent, roster } from '../server/rivals.ts';
import { DuelSim } from '../src/game/duel.ts';
import { Brain } from '../src/game/brain.ts';
import { HATS, SKINS, TRAILS } from '../src/game/goods.ts';
import { FriendNotices } from '../server/friend-notices.ts';
import { Store } from '../server/store.ts';
import { PROTOCOL } from '../src/net/protocol.ts';
import type { ClientMsg, ServerMsg } from '../src/net/protocol.ts';
import { TIERS, cupsFor, heightOf, rankOf } from '../src/net/rank.ts';

const TOKEN = '1:test', wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
function sign(id: number, name: string, start = '') {
  const p: Record<string, string> = { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id, first_name: name, language_code: 'ru' }), ...(start ? { start_param: start } : {}) };
  const key = createHmac('sha256', 'WebAppData').update(TOKEN).digest();
  return new URLSearchParams({ ...p, hash: createHmac('sha256', key).update(Object.keys(p).sort().map((k) => `${k}=${p[k]}`).join('\n')).digest('hex') }).toString();
}
function setup() {
  const store = new Store(join(tmpdir(), `social-${process.pid}-${Math.random()}.json`)), notes: string[] = [];
  store.flush = () => {};
  const rooms = new Rooms({ store, token: TOKEN, grace: 30, pause: 10, countdown: 0, challenge: async () => true, note: (k, to, name) => { notes.push(`${k}:${name}>${to}`); } });
  const client = (id: number, name: string, start = '') => {
    const log: ServerMsg[] = [], c = rooms.accept({ send: (m) => log.push(structuredClone(m)), close: () => {} }), say = (m: ClientMsg) => c.message(m);
    say({ t: 'hi', v: PROTOCOL, init: id ? sign(id, name, start) : '', guest: name, skin: 'drop', hat: '', trail: '', lang: 'ru' });
    const last = <T extends ServerMsg['t']>(t: T) => log.findLast((m) => m.t === t) as Extract<ServerMsg, { t: T }> | undefined;
    return { say, log, last, close: c.close };
  };
  const notices = new FriendNotices(store, async (to, name, _ru, kind) => { notes.push(`${kind}:${name}>${to}`); return true; });
  return { store, rooms, notes, client, notices };
}
/** The one who sits in `loser` dies in both rounds. */
async function lose(loser: ReturnType<ReturnType<typeof setup>['client']>) {
  for (const round of [1, 2]) { loser.say({ t: 'dead', m: 5, round, k: 100 }); await wait(420); if (round === 1) await wait(20); }
}

test('fallback respects cancellation, app visibility, bots-off and human priority', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: Date.now() });
  const { client, rooms } = setup(), a = client(1, 'A'), b = client(2, 'B');
  const seek = { t: 'seek', on: true, bots: true } as const;
  a.say(seek); a.say({ t: 'seek', on: false });
  t.mock.timers.tick(5000);
  assert.equal(rooms.size.seek, 0);
  a.say(seek); a.say({ ...seek, bots: false });
  t.mock.timers.tick(5000);
  assert.equal(a.last('room'), undefined);
  a.say(seek); a.say({ t: 'away', on: true });
  t.mock.timers.tick(5000);
  assert.equal(a.last('room'), undefined);
  b.say(seek); a.say({ t: 'away', on: false });
  assert.equal(a.last('room')!.players[1].name, 'B');
  assert.equal(a.last('room')!.code, b.last('room')!.code);
  assert.equal(rooms.size.seek, 0);
});

test('automatic duel matches in a couple of seconds, exposes a full user-like profile, and cleans up on disconnect', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: Date.now() });
  const { client, rooms, store } = setup(), a = client(1, 'A');
  store.data.users['1'].cups = 7;
  a.say({ t: 'seek', on: true });
  t.mock.timers.tick(1999);
  assert.equal(a.last('room'), undefined);
  t.mock.timers.tick(2001);
  const p = a.last('room')!.players[1];
  assert.ok(!p.bot && !p.id && p.tg && p.k && /^[a-f0-9]{16}$/.test(p.k));
  assert.deepEqual(rooms.size, { rooms: 1, online: 1, seek: 0 });
  const prof = rooms.botProfile(p.k, '1', true)!;
  assert.ok(prof);
  assert.deepEqual([prof.k, prof.name, prof.cups, prof.look], [p.k, p.name, p.cups, [p.skin, p.hat, p.trail ?? '']]);
  assert.ok(prof.peak >= prof.cups && prof.climb > 0 && prof.lv > 0 && prof.stars > 0 && prof.wins > 0);
  a.say({ t: 'dead', round: 1, k: 1, m: 99999 });
  a.say({ t: 'pal' });
  t.mock.timers.tick(500);
  assert.ok(a.last('n'));
  assert.equal(a.last('end'), undefined);
  assert.deepEqual(a.last('pal'), { t: 'pal', s: 'sent', name: p.name, rival: true });
  assert.equal(rooms.botProfile(p.k, '1', true)!.sent, true);
  assert.deepEqual(Object.keys(store.data.users), ['1']);
  a.close(); t.mock.timers.tick(100);
  assert.equal(store.data.users['1'].cups, 3);
  assert.deepEqual(store.data.users['1'].rivals![p.skin], [0, 1]);
  assert.deepEqual(rooms.botProfile(p.k, '1', true)!.vs, [0, 1]);
  assert.deepEqual(rooms.size, { rooms: 0, online: 0, seek: 0 });
});

test('bot match records, cup floor, peak, idle wins and guest isolation', () => {
  const { client, store } = setup();
  client(1, 'A');
  assert.equal(store.rateBot('guest', 'lime', true, true), null);
  assert.deepEqual(store.rateBot('1', 'lime', false, true), { cups: 0, diff: 0 });
  assert.deepEqual(store.rateBot('1', 'lime', true, false), { cups: 0, diff: 0 });
  assert.deepEqual(store.rateBot('1', 'lime', true, true), { cups: 12, diff: 12 });
  assert.deepEqual(store.rateBot('1', 'lime', false, true), { cups: 8, diff: -4 });
  const u = store.data.users['1'];
  assert.equal(u.peak, 12);
  assert.deepEqual(u.rivals!.lime, [2, 2]);
  assert.equal(new Set(roster.map(q => q[2])).size, roster.length);
  for (const [, , skin, hat, trail, , cups, peak, climb, lv, stars, wins] of roster) {
    assert.ok(SKINS.some(s => s.id === skin) && HATS.some(h => h.id === hat) && TRAILS.some(t => t.id === trail));
    assert.ok(peak >= cups && climb > 0 && lv >= 1 && lv <= 30 && stars <= lv * 3 && wins > 0);
    assert.notEqual(opponent(true, 100, 'bot-' + skin).skin, skin);
  }
});

test('a ranked rival and a phone agree on jumps and deaths across styles', () => {
  const winners = new Set<number>();
  for (let seed = 1; seed <= 12; seed++) {
    const phone = new DuelSim(seed, 0, 500), player = new Brain(phone, 0, seed ^ 1234);
    const bot = new BotRound(seed, 500, roster[seed][5], 0);
    for (let t = 32; t < 90000; t += 32) {
      phone.advance(Math.floor(t * 0.12)); player.think(0.032);
      if (t % 96 === 0) bot.receive(phone.packet(1, 0));
      const state = bot.advance(t, 1);
      if (state.packet) phone.receive(state.packet);
      if (state.winner === null) continue;
      assert.ok(state.played && phone.f[1].launches > 0);
      assert.ok(phone.f[1 - state.winner].dead);
      assert.equal(phone.stats.fixes, 0);
      winners.add(state.winner);
      break;
    }
  }
  assert.equal(winners.size, 2);
});

test('strangers are paired, play for cups and never see each other’s Telegram id', async () => {
  const { client, store } = setup(), a = client(1, 'Аня'), b = client(2, 'Боря');
  a.say({ t: 'seek', on: true });
  assert.equal(a.last('room'), undefined);
  b.say({ t: 'seek', on: true });
  const room = b.last('room')!, me = room.you;
  assert.ok(room.rnd && b.last('go'));
  assert.deepEqual([room.players[me].id, room.players[1 - me].id, room.players[1 - me].name], ['2', '', 'Аня']);
  await lose(b);
  const end = a.last('end')!, seat = a.last('room')!.you;
  assert.deepEqual([end.over, end.cups![seat], end.diff![seat], end.diff![1 - seat]], [true, 30, 30, -0]);
  assert.equal(store.data.users['1'].cups, 30);
  assert.equal(store.data.users['1'].friends['2'], undefined, 'a random duel does not make friends by itself');
});

test('a repeated search request does not throw the player out of the fight', () => {
  const { client } = setup(), a = client(1, 'A'), b = client(2, 'B');
  a.say({ t: 'seek', on: true }); b.say({ t: 'seek', on: true }); b.say({ t: 'seek', on: true }); a.say({ t: 'seek', on: true });
  assert.ok(a.last('go') && !a.last('end') && !b.last('end') && !a.last('left'));
});

test('leaving between the rounds is a defeat', async () => {
  const { client, store } = setup(), a = client(1, 'A'), b = client(2, 'B');
  store.data.users['2'].cups = 300;
  store.data.users['1'].cups = 300;
  a.say({ t: 'seek', on: true }); b.say({ t: 'seek', on: true });
  b.say({ t: 'dead', m: 5, round: 1, k: 100 });
  await wait(403);
  b.say({ t: 'leave' });
  assert.ok(a.last('end')!.over);
  assert.ok(store.data.users['2'].cups! < 300 && store.data.users['1'].cups! > 300);
});

test('a search ends with a cancel, a lost connection or a minimised game', () => {
  const { client } = setup(), a = client(1, 'A'), b = client(2, 'B'), c = client(3, 'C');
  a.say({ t: 'seek', on: true }); a.say({ t: 'seek', on: false });
  b.say({ t: 'seek', on: true }); b.close();
  c.say({ t: 'seek', on: true });
  assert.equal(c.last('room'), undefined);
  c.say({ t: 'away', on: true });
  a.say({ t: 'seek', on: true });
  assert.equal(a.last('room'), undefined, 'nobody is sent against a sleeping phone');
  c.say({ t: 'away', on: false });
  assert.ok(a.last('go') && c.last('go'));
});

test('guests may play but win no cups', async () => {
  const { client, store } = setup(), a = client(1, 'A'), g = client(0, 'abcdef123456');
  a.say({ t: 'seek', on: true }); g.say({ t: 'seek', on: true });
  await lose(g);
  assert.ok(a.last('end')!.over);
  assert.equal(a.last('end')!.cups, undefined);
  assert.equal(store.data.users['1'].cups, undefined);
  g.say({ t: 'pal' });
  assert.equal(a.last('pal'), undefined);
});

test('friendship after a fight: offer, answer, and a mutual wish', async () => {
  const { client, store, notes, notices } = setup(), a = client(1, 'Аня'), b = client(2, 'Боря');
  a.say({ t: 'pal' });
  assert.equal(a.last('pal'), undefined, 'there was no fight yet');
  a.say({ t: 'seek', on: true }); b.say({ t: 'seek', on: true });
  a.say({ t: 'pal' });
  assert.deepEqual([a.last('pal')!.s, b.last('pal')!.s], ['sent', 'wants']);
  assert.equal(b.last('pal')!.rival, true);
  await notices.tick(true);
  assert.deepEqual(notes, ['pal:Аня>2']);
  const [ask] = b.last('friends')!.asks;
  assert.equal(ask.name, 'Аня');
  assert.ok(!/^\d+$/.test(ask.k), 'the key does not reveal the id');
  a.say({ t: 'answer', k: ask.k, yes: true });
  assert.equal(store.data.users['1'].friends['2'], undefined, 'only the one who was asked may accept');
  b.say({ t: 'answer', k: ask.k, yes: true });
  assert.deepEqual([a.last('pal')!.s, a.last('friends')!.friends.map((f) => f.name), b.last('friends')!.asks], ['both', ['Боря'], []]);
  b.say({ t: 'answer', k: ask.k, yes: true });
  await notices.tick(true);
  assert.deepEqual(notes, ['pal:Аня>2', 'accepted:Боря>1']);

  const c = client(3, 'Вера'), d = client(4, 'Гоша');
  c.say({ t: 'seek', on: true }); d.say({ t: 'seek', on: true });
  c.say({ t: 'pal' }); d.say({ t: 'pal' });
  assert.ok(store.data.users['3'].friends['4'] && store.data.users['4'].friends['3']);
  assert.deepEqual(store.asks('4'), []);
  await notices.tick(true);

  // The rival has gone: the offer waits, and the bot tells about it once.
  const e = client(5, 'Ева'), f = client(6, 'Фёдор');
  e.say({ t: 'seek', on: true }); f.say({ t: 'seek', on: true });
  f.close(); e.say({ t: 'pal' }); e.say({ t: 'pal' });
  await notices.tick(true);
  await notices.tick(true);
  assert.deepEqual(notes, ['pal:Аня>2', 'accepted:Боря>1', 'accepted:Гоша>3', 'pal:Ева>6']);
  assert.equal(client(6, 'Фёдор').last('me')!.asks.length, 1);
});

test('an invited friend counts once, after really playing', () => {
  const { client, store, notes, rooms } = setup(), a = client(1, 'Аня'), { code } = a.last('me')!.refs;
  assert.match(code, /^[A-Z0-9]{6}$/);
  assert.equal(rooms.inviter(`r_${code}`), '1');
  const b = client(2, 'Боря', `r_${code}`);
  assert.equal(b.last('me')!.refs.by, 'Аня');
  assert.ok(store.data.users['1'].friends['2']);
  assert.equal(store.data.users['2'].src, 'friend');
  store.report('2', { pr: [0, 0, 5, 3, 1] });
  assert.equal(store.refs('1').list[0].ok, false);
  store.report('2', { pr: [1, 1, 5, 3, 1] }); store.report('2', { pr: [3, 2, 5, 3, 1] });
  assert.deepEqual(a.last('me')!.refs.list.map((r) => [r.name, r.ok]), [['Боря', true]]);
  assert.equal(a.log.filter((m) => m.t === 'me').length, 2);
  // An old player with a new link, own link and an unknown code change nothing.
  client(3, 'В'); client(3, 'В', `r_${code}`); client(1, 'Аня', `r_${code}`).close(); client(4, 'Г', 'r_ZZZZZZ');
  assert.equal(store.data.users['1'].refs!.length, 1);
  a.close();
  client(5, 'Д', `r_${code}`); store.report('5', { pr: [1, 0, 0, 0, 0] });
  assert.deepEqual(notes, ['ref:Д>1']);
  store.forget('2'); store.forget('1');
  assert.equal(store.byCode(code), '');
  assert.equal(store.data.users['5'].by, undefined);
});

test('the bot calls only those who asked, are away and have not been called lately', () => {
  const { store } = setup(), now = Date.now();
  for (const id of ['1', '2', '3']) store.touch(id, id, 'ru');
  store.setBell('1', true); store.setBell('2', true);
  assert.deepEqual(store.ringers(now, (id) => id === '2'), ['1']);
  assert.deepEqual(store.ringers(now + 60_000, () => false), ['2']);
  assert.deepEqual(store.ringers(now + 4 * 3600_000, () => false).sort(), ['1', '2']);
});

test('ranks grow step by step and cups never fall below zero', () => {
  let was = -1;
  for (let c = 0; c < 1600; c++) { const h = heightOf(c), r = rankOf(c); assert.ok(h === was || h === was + 1, `${c}`); assert.ok(r.p >= 0 && r.p <= 1); was = h; }
  assert.equal(rankOf(1400).tier, TIERS.length - 1);
  assert.ok(cupsFor(100, 400, true) > cupsFor(100, 100, true) && cupsFor(400, 100, false) < cupsFor(400, 700, false));
  for (const c of [0, 3, 50, 500]) assert.ok(c + cupsFor(c, 0, false) >= 0);
});

test('the one who stays learns why the fight has ended', async () => {
  const { client } = setup(), a = client(1, 'A'), b = client(2, 'B');
  a.say({ t: 'seek', on: true }); b.say({ t: 'seek', on: true });
  b.say({ t: 'leave' });
  assert.deepEqual([a.last('end')!.quit, a.last('end')!.over, a.last('end')!.winner === a.last('room')!.you, a.last('left')?.t], ['left', true, true, 'left']);
  const c = client(3, 'C'), d = client(4, 'D');
  c.say({ t: 'seek', on: true }); d.say({ t: 'seek', on: true });
  d.close();
  await wait(60);
  assert.equal(c.last('end')!.quit, 'lost');
  const e = client(5, 'E'), f = client(6, 'F');
  e.say({ t: 'seek', on: true }); f.say({ t: 'seek', on: true });
  await lose(f);
  assert.equal(e.last('end')!.quit, undefined, 'an honest win is not an escape');
});

test('a phone that went silent low above the goo does not win the round', async () => {
  const { client } = setup(), a = client(1, 'A'), b = client(2, 'B');
  a.say({ t: 'seek', on: true }); b.say({ t: 'seek', on: true });
  const n = (m: number) => ({ t: 'n' as const, r: 1, k: 10, a: 0, f: 0, q: [], s: [], l: 0, m });
  a.say(n(40)); b.say(n(2));
  await wait(1600);
  // 14 s into the round: the goo is far above 2 m.
  a.say({ t: 'dead', m: 40, round: 1, k: 14 * 120 });
  await wait(420);
  assert.equal(a.last('end')!.winner, a.last('room')!.you);
  await wait(20);
  // Same height, but only one phone is there to tell about it.
  a.say({ ...n(3), r: 2 }); b.say({ ...n(3), r: 2 });
  await wait(1600);
  a.say({ t: 'dead', m: 3, round: 2, k: 100 });
  await wait(420);
  assert.deepEqual([a.last('end')!.winner, a.last('end')!.over], [a.last('room')!.you, true]);
});

test('a profile shows the look and the records, and keeps private things for friends', () => {
  const { client, store } = setup(), a = client(1, 'Аня');
  client(2, 'Боря');
  a.say({ t: 'look', skin: 'gold', hat: 'crown', trail: 'fire' });
  store.report('1', { pr: [0b1011, 7, 0, 0, 0] });
  Object.assign(store.data.users['1'], { cups: 120, peak: 260, best: [77, 1], wins: 4 });
  const k = store.keyOf('1'), p = store.profile('1', '2', true);
  assert.equal(store.byKey(k), '1');
  assert.ok(!k.includes('1'.repeat(16)) && /^[a-f0-9]{16}$/.test(k));
  assert.deepEqual([p.name, p.look, p.lv, p.stars, p.climb, p.wins, p.cups, p.peak, p.place], ['Аня', ['gold', 'crown', 'fire'], 3, 7, 77, 4, 120, 260, 1]);
  assert.deepEqual([p.fr, p.on, p.vs, p.id], [false, undefined, undefined, undefined]);
  store.befriend('1', '2');
  const q = store.profile('1', '2', true);
  assert.deepEqual([q.fr, q.on, q.vs, q.id], [true, true, [0, 0], '1']);
  assert.ok(store.profile('1', '1', true).me);
  store.forget('1');
  assert.equal(store.byKey(k), '');
});

test('a profile request to an offline player waits for the bot and survives a reconnect', async () => {
  const { client, store, notes, notices } = setup(), a = client(1, 'Аня'), b = client(2, 'Боря');
  b.close();
  a.say({ t: 'pal', k: store.keyOf('2') });
  assert.equal(a.last('pal')!.s, 'sent');
  await notices.tick(false);
  assert.deepEqual(notes, []);
  await notices.tick(true);
  assert.deepEqual(notes, ['pal:Аня>2']);
  assert.ok(store.profile('2', '1', false).sent);
  const b2 = client(2, 'Боря'), [ask] = b2.last('me')!.asks;
  assert.equal(ask.name, 'Аня');
  b2.say({ t: 'pal', k: ask.k });
  await notices.tick(true);
  assert.deepEqual(notes, ['pal:Аня>2', 'accepted:Боря>1']);
  assert.ok(store.data.users['1'].friends['2'] && store.data.users['2'].friends['1']);
  a.say({ t: 'pal', k: store.keyOf('1') });
  assert.equal(store.asks('1').length, 0, 'nobody befriends oneself');
});

test('an unrelated request during a duel does not change the rival button or notify twice', async () => {
  const { client, store, notes, notices } = setup(), a = client(1, 'Аня'), b = client(2, 'Боря'), c = client(3, 'Вера');
  b.say({ t: 'seek', on: true }); c.say({ t: 'seek', on: true });
  for (let i = 0; i < 2; i++) a.say({ t: 'pal', k: store.keyOf('2') });
  assert.equal(b.last('pal')!.rival, false);
  assert.equal(b.log.filter(m => m.t === 'pal').length, 1);
  assert.equal(b.last('friends')!.asks.length, 1);
  await Promise.all([notices.tick(true), notices.tick(true)]);
  assert.deepEqual(notes, ['pal:Аня>2']);
  b.say({ t: 'answer', k: store.keyOf('1'), yes: false });
  assert.deepEqual(b.last('friends')!.asks, []);
  await notices.tick(true);
  assert.deepEqual(notes, ['pal:Аня>2']);
});

test('failed bot sends are bounded, do not erase the request and stop after an answer', async () => {
  const { client, store } = setup(), a = client(1, 'Аня'), b = client(2, 'Боря');
  let count = 0;
  const bot = new FriendNotices(store, async (_to, _name, _ru, kind) => { if (kind === 'accepted') return true; count++; return false; });
  const request = () => a.say({ t: 'pal', k: store.keyOf('2') });
  request();
  const now = Date.now();
  for (const ms of [0, 1000, 120000, 720000, 1500000]) await bot.tick(true, now + ms);
  assert.equal(count, 3);
  assert.equal(store.asks('2').length, 1);
  b.say({ t: 'answer', k: store.keyOf('1'), yes: false });
  request();
  await bot.tick(true);
  b.say({ t: 'answer', k: store.keyOf('1'), yes: true });
  await bot.tick(true, now + 300000);
  assert.equal(count, 4);
  assert.deepEqual(store.data.notices, []);
});

test('only the offline sender gets an acceptance, and an older bot can keep delivering offers', async () => {
  const { client, store, notes, notices } = setup(), a = client(1, 'Аня'), b = client(2, 'Боря'), c = client(3, 'Вера');
  a.say({ t: 'pal', k: store.keyOf('2') });
  a.close();
  b.say({ t: 'answer', k: store.keyOf('1'), yes: true });
  c.say({ t: 'pal', k: store.keyOf('2') });
  await notices.tick(true, Date.now(), false);
  assert.deepEqual(notes, ['pal:Вера>2']);
  await notices.tick(false);
  await notices.tick(true);
  await notices.tick(true);
  assert.deepEqual(notes, ['pal:Вера>2', 'accepted:Боря>1']);
});

test('automatic friendships and removed friends never trigger acceptance messages', async () => {
  const { client, store, notes, notices } = setup(), a = client(1, 'Аня'), b = client(2, 'Боря');
  a.say({ t: 'pal', k: store.keyOf('2') });
  b.say({ t: 'answer', k: store.keyOf('1'), yes: true });
  store.unfriend('2', '1');
  store.befriend('1', '2');
  await notices.tick(true);
  assert.deepEqual(notes, []);
});
