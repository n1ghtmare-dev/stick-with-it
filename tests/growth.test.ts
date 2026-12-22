import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { sourceOf, verifyInit } from '../server/auth.ts';
import { Stories } from '../server/stories.ts';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);

test('direct links carry their source', () => {
  assert.deepEqual(['tiktok', 'd_ABC234', '', '<b>', 'cat-tgapp'].map((s) => sourceOf(s)), ['tiktok', 'friend', 'app', 'app', 'cat-tgapp']);
  const p: Record<string, string> = { auth_date: String(Math.floor(Date.now() / 1000)), start_param: 'vk', user: '{"id":7,"first_name":"A"}' };
  const key = createHmac('sha256', 'WebAppData').update('1:t').digest();
  const hash = createHmac('sha256', key).update(Object.keys(p).sort().map((k) => `${k}=${p[k]}`).join('\n')).digest('hex');
  assert.equal(verifyInit(new URLSearchParams({ ...p, hash }).toString(), '1:t')?.start, 'vk');
  assert.equal(verifyInit(new URLSearchParams({ ...p, start_param: 'fake', hash }).toString(), '1:t'), null);
});

test('story pictures are jpegs, throttled per player, and expire', () => {
  const s = new Stories(), t = 1e6;
  assert.throws(() => s.add('1', Buffer.from('<html>'), t));
  const id = s.add('1', JPEG, t);
  assert.ok(s.get(id, t));
  for (let i = 0; i < 4; i++) assert.ok(s.add('1', JPEG, t));
  assert.equal(s.add('1', JPEG, t), '');
  assert.ok(s.add('2', JPEG, t));
  assert.ok(s.add('1', JPEG, t + 61000));
  assert.equal(s.get(id, t + 3601000), null);
});
