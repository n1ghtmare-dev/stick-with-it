import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { verifyInit } from '../server/auth.ts';
import { Rooms } from '../server/rooms.ts';
import { Store } from '../server/store.ts';
import { PROTOCOL, duelGoo } from '../src/net/protocol.ts';
import type { ClientMsg, ServerMsg } from '../src/net/protocol.ts';

const TOKEN = '1:test', wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
function sign(id: number, name: string, age = 0) {
  const p: Record<string, string> = { auth_date: String(Math.floor(Date.now() / 1000) - age), user: JSON.stringify({ id, first_name: name, language_code: 'ru' }) };
  const key = createHmac('sha256', 'WebAppData').update(TOKEN).digest();
  const hash = createHmac('sha256', key).update(Object.keys(p).sort().map((k) => `${k}=${p[k]}`).join('\n')).digest('hex');
  return new URLSearchParams({ ...p, hash }).toString();
}
function setup() {
  const store = new Store(join(tmpdir(), `stick-${process.pid}-${Math.random()}.json`)), sent: string[] = [];
  store.flush = () => {};
  const rooms = new Rooms({ store, token: TOKEN, grace: 30, pause: 20, countdown: 0, challenge: async (to, from, _c, w) => { sent.push(`${from}>${to}${w ? ' waiting' : ''}`); return true; } });
  const client = (id: number, name: string, room?: string) => {
    const log: ServerMsg[] = [], c = rooms.accept({ send: (m) => log.push(structuredClone(m)), close: () => {} });
    const say = (m: ClientMsg) => c.message(m);
    say({ t: 'hi', v: PROTOCOL, init: id ? sign(id, name) : '', guest: name, skin: 'drop', hat: '', trail: '', lang: 'ru', room });
    const last = <T extends ServerMsg['t']>(t: T) => log.findLast((m) => m.t === t) as Extract<ServerMsg, { t: T }> | undefined;
    return { say, log, last, close: c.close };
  };
  return { store, sent, client };
}

test('initData is accepted only when signed and fresh', () => {
  assert.equal(verifyInit(sign(7, 'Аня'), TOKEN)?.id, 7);
  assert.equal(verifyInit(sign(7, 'Аня'), '1:other'), null);
  assert.equal(verifyInit(sign(7, 'Аня').replace('7', '8'), TOKEN), null);
  assert.equal(verifyInit(sign(7, 'Аня', 80 * 3600), TOKEN), null);
});

test('a full match: join by link, become friends, first to two wins, rematch', async () => {
  const { client, store } = setup(), a = client(1, 'Аня');
  a.say({ t: 'create' });
  const b = client(2, 'Боря', a.last('room')!.code);
  assert.equal(a.last('go')!.seed, b.last('go')!.seed);
  assert.deepEqual(a.last('friends')!.friends.map((f) => f.name), ['Боря']);
  for (const round of [1, 2]) {
    assert.equal(a.last('go')!.round, round);
    b.say({ t: 'dead', m: 10, round, k: 500 });
    await wait(440);
    assert.equal(a.last('end')!.winner, 0);
    await wait(40);
  }
  assert.ok(a.last('end')!.over);
  assert.deepEqual(store.data.users['1'].friends['2'], [1, 0]);
  a.say({ t: 'again' }); b.say({ t: 'again' });
  assert.deepEqual([b.last('go')!.round, b.last('go')!.score], [1, [0, 0]]);
});

test('near-simultaneous deaths are judged by the match clock, not by the faster network', async () => {
  const { client } = setup(), a = client(1, 'A');
  a.say({ t: 'create' });
  const b = client(2, 'B', a.last('room')!.code);
  a.say({ t: 'dead', m: 60, round: 1, k: 500 }); b.say({ t: 'dead', m: 55, round: 1, k: 512 });
  await wait(440);
  assert.equal(b.last('end')!.winner, 1);
});

test('a dropped player may return, otherwise forfeits', async () => {
  const { client } = setup(), a = client(1, 'A');
  a.say({ t: 'create' });
  const { code } = a.last('room')!, b = client(2, 'B', code);
  b.close();
  const b2 = client(2, 'B', code);
  await wait(60);
  assert.equal(a.last('left'), undefined);
  b2.close();
  await wait(60);
  assert.deepEqual([a.last('end')!.winner, a.last('end')!.over, a.last('left')?.t], [0, true, 'left']);
});

test('a room takes two; invites reach friends only and are throttled', () => {
  const { client, sent } = setup(), a = client(1, 'A');
  a.say({ t: 'create' });
  const { code } = a.last('room')!;
  client(2, 'B', code);
  assert.equal(client(3, 'C', code).last('err')!.e, 'full');
  assert.equal(client(3, 'C', 'NOSUCH').last('err')!.e, 'gone');
  a.say({ t: 'invite', id: '3' });
  assert.deepEqual(sent, []);
  a.say({ t: 'invite', id: '2' }); a.say({ t: 'invite', id: '2' });
  assert.deepEqual(sent, ['A>2']);
  assert.equal(a.last('err')!.e, 'wait');
});

test('a friend who is in the game gets the call on screen and may answer it', () => {
  const { client } = setup(), a = client(1, 'Аня');
  a.say({ t: 'create' });
  const b = client(2, 'Боря', a.last('room')!.code);
  b.say({ t: 'leave' });
  a.say({ t: 'look', skin: 'gold', hat: 'crown', trail: 'fire' });
  a.say({ t: 'invite', id: '2' });
  const call = b.last('call')!;
  assert.deepEqual([call.from.name, call.from.skin, call.from.hat], ['Аня', 'gold', 'crown']);
  b.say({ t: 'decline', code: call.code, late: true });
  assert.equal(a.last('declined')!.late, true);
  b.say({ t: 'join', code: call.code });
  assert.equal(a.last('go')!.round, 1);
});

test('a call disappears when refused, withdrawn or answered elsewhere, and waits for those who come later', () => {
  const { client } = setup(), a = client(1, 'A');
  a.say({ t: 'create' });
  const b = client(2, 'B', a.last('room')!.code);
  b.say({ t: 'leave' }); b.close();
  a.say({ t: 'invite', id: '2' });
  const b1 = client(2, 'B'), b2 = client(2, 'B'), { code } = b1.last('call')!;
  assert.equal(b2.last('call')!.code, code);
  // Strangers cannot answer for a friend.
  client(3, 'C').say({ t: 'decline', code, late: false });
  assert.equal(a.last('declined'), undefined);
  b1.say({ t: 'join', code });
  assert.equal(b2.last('uncall')!.code, code);
  assert.equal(b1.last('uncall'), undefined);
  assert.ok(a.last('go'));
});

test('the host who left the app is pinged when a friend arrives', () => {
  const { client, sent } = setup(), a = client(1, 'A');
  a.say({ t: 'create' });
  const { code } = a.last('room')!;
  a.close();
  client(2, 'B', code);
  assert.deepEqual(sent, ['B>1 waiting']);
});

test('duel goo only rises', () => { for (let t = 0; t < 200; t++) assert.ok(duelGoo(t + 1) < duelGoo(t)); });
