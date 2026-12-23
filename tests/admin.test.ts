import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { News } from '../server/news.ts';
import type { NewsMsg } from '../server/news.ts';
import { Rooms } from '../server/rooms.ts';
import { Store, dayOf } from '../server/store.ts';
import { daily, finished, funnel, retention, sources } from '../src/admin/stats.ts';
import type { AdminData, AdminUser } from '../src/admin/types.ts';
import { PROTOCOL } from '../src/net/protocol.ts';

const user = (o: Partial<AdminUser>): AdminUser => ({ id: '1', name: 'A', un: '', lang: 'ru', src: '', plat: '', at: 0, seen: 0, on: false, days: [], opens: 0, time: 0, lv: 0, stars: 0, drops: 0, jumps: 0, pops: 0, best: 0, wins: 0, losses: 0, rank: '', cups: 0, refs: 0, friends: [], ...o });
const fresh = () => { const s = new Store(join(tmpdir(), `admin-${process.pid}-${Math.random()}.json`)); s.flush = () => {}; return s; };

test('days split into new and returning players', () => {
  const d: AdminData = { now: 0, today: 100, duels: 3, log: [[99, 2, 600]], users: [user({ days: [98, 99, 100] }), user({ days: [100] }), user({ days: [99] })] };
  assert.deepEqual(daily(d, 3).map((r) => [r.fresh, r.back, r.duels, r.minutes]), [[1, 0, 0, 0], [1, 1, 2, 10], [1, 1, 0, 0]]);
});

test('retention counts only players whose day has already passed', () => {
  const u = [user({ days: [95, 96] }), user({ days: [95] }), user({ days: [99, 100] }), user({ days: [100] })];
  assert.deepEqual(retention(u, 100, 1), { back: 1, of: 2 });
  assert.deepEqual(retention(u, 100, 7), { back: 0, of: 0 });
});

test('level funnel and sources', () => {
  const u = [user({ lv: 0b111, src: 'tiktok', days: [1, 2], wins: 1, time: 600 }), user({ lv: 0b1, src: 'tiktok', days: [1] }), user({ lv: 0b101, src: 'friend', days: [1] })];
  assert.deepEqual(funnel(u).slice(0, 4), [3, 1, 2, 0]);
  assert.equal(finished(u[0]), 3);
  assert.deepEqual(sources(u)[0], { src: 'tiktok', users: 2, again: 1, duelists: 1, minutes: 5 });
});

test('self-reports are clamped and strangers are ignored', () => {
  const s = fresh();
  s.touch('1', 'A', 'ru');
  s.report('1', { un: '<script>', plat: 'ios', open: true, pr: [2 ** 40, 500, -5, 'x', 7] });
  s.report('2', { open: true });
  const [u] = s.admin(() => true).users;
  assert.deepEqual([u.un, u.plat, u.opens, u.lv, u.stars, u.drops, u.jumps, u.pops, u.on], ['', 'ios', 1, 2 ** 30 - 1, 90, 0, 0, 7, true]);
  assert.deepEqual(u.days, [dayOf(Date.now())]);
  assert.equal(s.admin(() => false).users.length, 1);
});

test('time counts while the app is on screen', () => {
  const s = fresh(), real = Date.now;
  let now = real();
  Date.now = () => now;
  try {
    const rooms = new Rooms({ store: s, token: '', challenge: async () => true }), c = rooms.accept({ send: () => {}, close: () => {} });
    c.message({ t: 'hi', v: PROTOCOL, init: '', guest: 'abcdef123456', skin: '', hat: '', trail: '', lang: 'ru' });
    s.touch('gabcdef123456', 'G', 'ru');
    now += 40000; c.message({ t: 'away', on: true });
    now += 50000; c.message({ t: 'away', on: false });
    now += 20000; c.close();
    assert.equal(Math.round(s.data.users.gabcdef123456.time!), 60);
  } finally { Date.now = real; }
});

test('forgetting erases a player everywhere and ends the session', () => {
  const s = fresh(), rooms = new Rooms({ store: s, token: '', challenge: async () => true });
  let closed = 0;
  const c = rooms.accept({ send: () => {}, close: () => { closed++; } });
  c.message({ t: 'hi', v: PROTOCOL, init: '', guest: 'abcdef123456', skin: '', hat: '', trail: '', lang: 'ru' });
  const id = 'gabcdef123456';
  s.touch(id, 'G', 'ru'); s.touch('2', 'B', 'ru'); s.befriend(id, '2'); s.score(id, 50, 20800, 1); s.score('2', 40, 20800, 1);
  rooms.kick(id); s.forget(id); c.close();
  assert.equal(closed, 1);
  assert.deepEqual([Object.keys(s.data.users), s.data.users['2'].friends, Object.keys(s.data.days[20800])], [['2'], {}, ['2']]);
});

test('a new player is announced once, and only after Telegram has accepted it', async () => {
  const s = fresh(), sent: NewsMsg[] = [], t = Date.now();
  let ok = false;
  const n = new News(s, async (m) => { sent.push(m); return ok; });
  s.setAdmin('1');
  s.touch('1', 'Owner', 'ru'); s.touch('2', 'B', 'ru', 'tiktok'); s.touch('3', 'C', 'en'); s.touch('2', 'B', 'ru');
  await n.tick(true, t + 1000);
  await n.tick(false, t + 6000);
  assert.equal(sent.length, 0, 'too early, then no link to the bot');
  await n.tick(true, t + 6000);
  await n.tick(true, t + 20_000);
  assert.equal(sent.length, 1, 'a failed message is not repeated at once');
  ok = true; s.forget('3');
  await n.tick(true, t + 70_000);
  assert.deepEqual(sent[1].fresh.map((u) => [u.id, u.src]), [['2', 'tiktok']]);
  s.touch('2', 'B', 'ru');
  await n.tick(true, t + 200_000);
  assert.equal(sent.length, 2);
  assert.deepEqual(s.data.news, []);
});
