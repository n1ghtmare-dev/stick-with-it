import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Rooms } from '../server/rooms.ts';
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
  return { store, rooms, notes, client };
}
/** The one who sits in `loser` dies in both rounds. */
async function lose(loser: ReturnType<ReturnType<typeof setup>['client']>) {
  for (const round of [1, 2]) { loser.say({ t: 'dead', m: 5, round, k: 100 }); await wait(420); if (round === 1) await wait(20); }
}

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
  const { client, store, notes } = setup(), a = client(1, 'Аня'), b = client(2, 'Боря');
  a.say({ t: 'pal' });
  assert.equal(a.last('pal'), undefined, 'there was no fight yet');
  a.say({ t: 'seek', on: true }); b.say({ t: 'seek', on: true });
  a.say({ t: 'pal' });
  assert.deepEqual([a.last('pal')!.s, b.last('pal')!.s], ['sent', 'wants']);
  const [ask] = b.last('friends')!.asks;
  assert.equal(ask.name, 'Аня');
  assert.ok(!/^\d+$/.test(ask.k), 'the key does not reveal the id');
  a.say({ t: 'answer', k: ask.k, yes: true });
  assert.equal(store.data.users['1'].friends['2'], undefined, 'only the one who was asked may accept');
  b.say({ t: 'answer', k: ask.k, yes: true });
  assert.deepEqual([a.last('pal')!.s, a.last('friends')!.friends.map((f) => f.name), b.last('friends')!.asks], ['both', ['Боря'], []]);

  const c = client(3, 'Вера'), d = client(4, 'Гоша');
  c.say({ t: 'seek', on: true }); d.say({ t: 'seek', on: true });
  c.say({ t: 'pal' }); d.say({ t: 'pal' });
  assert.ok(store.data.users['3'].friends['4'] && store.data.users['4'].friends['3']);
  assert.deepEqual(store.asks('4'), []);

  // The rival has gone: the offer waits, and the bot tells about it once.
  const e = client(5, 'Ева'), f = client(6, 'Фёдор');
  e.say({ t: 'seek', on: true }); f.say({ t: 'seek', on: true });
  f.close(); e.say({ t: 'pal' }); e.say({ t: 'pal' });
  assert.deepEqual(notes, ['pal:Ева>6']);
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
