import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Bot } from '../server/bot.ts';

function setup(reject = false) {
  const calls: { method: string; text: string; keyboard: string; photo: unknown }[] = [], seen: string[][] = [], gone: string[] = [];
  let admin = '';
  globalThis.fetch = (async (url: string, o: { body: string | FormData }) => {
    const method = url.split('/').pop()!, f = o.body, get = (k: string) => (f instanceof FormData ? f.get(k) : JSON.parse(f)[k]);
    const kb = get('reply_markup');
    calls.push({ method, text: String(get('text') ?? get('caption')), keyboard: typeof kb === 'string' ? kb : JSON.stringify(kb), photo: get('photo') });
    const ok = !(reject && method === 'sendPhoto');
    return { json: async () => (ok ? { ok, result: { photo: [{ file_id: 'FILE' }] } } : { ok, error_code: 400, description: 'test' }) };
  }) as unknown as typeof fetch;
  process.env.COVER = 'public/og.jpg';
  const bot = new Bot('1:t', {
    touch: (...a) => { seen.push(a); }, admin: () => admin, setAdmin: (id) => { admin = id; }, forget: async (id) => { gone.push(id); return true; },
    stats: async () => ({ users: 3, fresh: 1, active: 2, duels: 4, sources: [['tiktok', 2], ['', 1]] }),
  }, 'secret');
  const say = (text: string, id = 5, lang = 'ru') => bot.onMessage({ chat: { id, type: 'private' }, from: { id, first_name: 'Аня <3', language_code: lang }, text });
  return { calls, seen, gone, say, bot };
}

test('start greets with a picture, remembers the source and reuses the upload', async () => {
  const { calls, seen, say } = setup();
  await say('/start tiktok');
  await say('/start', 6, 'en');
  assert.deepEqual(seen.map((s) => s[3]), ['tiktok', '']);
  assert.match(calls[0].text, /Привет, Аня 3!/);
  assert.match(calls[1].text, /^<b>Hi/);
  assert.ok(calls[0].photo instanceof Blob);
  assert.equal(calls[1].photo, 'FILE');
  assert.match(calls[0].keyboard, /duel=1/);
});

test('greeting survives a failed picture', async () => {
  const { calls, say } = setup(true);
  await say('/start');
  assert.deepEqual(calls.map((c) => c.method), ['sendPhoto', 'sendMessage']);
});

test('an invitation opens the exact room', async () => {
  const { calls, seen, say } = setup();
  await say('/start d_ABC234');
  assert.match(calls[0].keyboard, /\?room=ABC234/);
  assert.equal(seen[0][3], 'friend');
});

test('statistics are for the one who holds the claim link', async () => {
  const { calls, say } = setup();
  await say('/start admin_wrong');
  await say('/start admin_secret', 7);
  await say('/start admin_secret', 8);
  await say('/stats', 8);
  await say('/stats', 7);
  assert.match(calls.at(-1)!.text, /tiktok: 2/);
  assert.equal(calls.filter((c) => c.text.includes('tiktok: 2')).length, 1);
});

test('an answer survives a short loss of connection, but is never sent twice', async () => {
  const { calls, say, bot } = setup(), ok = globalThis.fetch;
  bot.pause = 1;
  let fails = 3;
  globalThis.fetch = (async (...a: Parameters<typeof fetch>) => { if (fails-- > 0) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } }); return ok(...a); }) as typeof fetch;
  await say('/help');
  assert.equal(calls.length, 1);
  let cuts = 7;
  globalThis.fetch = (async (...a: Parameters<typeof fetch>) => { if (cuts-- > 0) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET', message: 'Client network socket disconnected before secure TLS connection was established' } }); return ok(...a); }) as typeof fetch;
  await say('/help');
  assert.equal(calls.length, 2, 'a cut handshake is repeated');
  let sent = 0;
  globalThis.fetch = (async () => { sent++; throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }); }) as typeof fetch;
  await say('/help');
  assert.equal(sent, 1);
});

test('deletion needs a confirmation and leaves no new record behind', async () => {
  const { calls, seen, gone, say } = setup();
  await say('/delete');
  assert.deepEqual(gone, []);
  await say('/delete_yes');
  assert.deepEqual([gone, seen], [['5'], []]);
  assert.match(calls.at(-1)!.text, /удалены/);
});

test('support reaches the owner escaped and is throttled', async () => {
  const { calls, say } = setup();
  await say('/start admin_secret', 9);
  calls.length = 0;
  await say('/support');
  assert.match(calls[0].text, /в том же сообщении/);
  calls.length = 0;
  await say('/support <b>не работает</b>');
  assert.match(calls[0].text, /&lt;b&gt;не работает/);
  assert.match(calls[1].text, /Передал/);
  await say('/support ещё');
  assert.equal(calls.length, 3);
  assert.match(calls[2].text, /через минуту/);
});

test('the owner learns about new players, one by one or as a crowd', async () => {
  const { calls, say, bot } = setup(), one = { id: '42', name: 'Лёва', un: 'leva', src: 'friend', plat: 'ios', lang: 'ru' };
  assert.equal(await bot.news({ fresh: [one], more: 0, users: 9 }), false);
  await say('/start admin_secret', 9);
  assert.equal(await bot.news({ fresh: [one], more: 0, users: 10 }), true);
  assert.match(calls.at(-1)!.text, /Новый игрок<[^]*id=42">Лёва<\/a> @leva[^]*iPhone[^]*Всего игроков: 10/);
  await bot.news({ fresh: [one, { ...one, id: '43', un: '', plat: '' }], more: 5, users: 17 });
  assert.match(calls.at(-1)!.text, /Новые игроки: 7[^]*пока только в боте[^]*и ещё 5/);
});

test('a personal link is a friend with a present, and the bot passes short news on', async () => {
  const { bot, calls, seen, say } = setup();
  await say('/start r_ABC234');
  assert.deepEqual(seen[0].slice(3), ['friend', 'r_ABC234']);
  assert.match(calls[0].text, /сундук/);
  await say('/start tiktok', 6);
  assert.equal(seen[1][4], '');
  assert.doesNotMatch(calls[1].text, /сундук/);
  assert.ok(await bot.note('pal', '5', 'Боря <b>', true) && await bot.note('seek', '5', 'Боря', true) && await bot.note('ref', '5', 'Bob', false));
  assert.match(calls[2].text, /&lt;b&gt;.*хочет дружить/);
  assert.match(calls[2].keyboard, /duel=1/);
  assert.match(calls[3].keyboard, /duel=find/);
  assert.match(calls[4].text, /200 drops/);
});

test('friendship acceptance is distinct from an offer and links to the friends list', async () => {
  const { calls, bot } = setup();
  assert.ok(await bot.note('accepted', '5', 'Аня <b>', true));
  assert.ok(await bot.note('accepted', '6', 'Bob & Alex', false));
  assert.match(calls[0].text, /Заявка принята.*Аня &lt;b&gt;/);
  assert.match(calls[1].text, /Bob &amp; Alex.*accepted your friend request/);
  assert.match(calls[0].keyboard, /duel=1/);
});
