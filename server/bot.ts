/** Telegram bot: greeting, duel invitations and source statistics. Long polling, no webhook. */
import { readFile } from 'node:fs/promises';
import { plat, src as source } from '../src/admin/labels.ts';
import { cleanName } from './auth.ts';
import type { NewsMsg } from './news.ts';

const GAME = 'https://indigosmart.ru/stick/', BOT = 'stickswithit_bot';
interface Msg { chat: { id: number; type: string }; from?: { id: number; first_name: string; last_name?: string; username?: string; language_code?: string }; text?: string }
type Button = { text: string; web_app?: { url: string }; url?: string };
interface Reply<T> { ok: boolean; result: T; error_code?: number; description?: string; parameters?: { retry_after?: number } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export interface Stats { users: number; fresh: number; active: number; duels: number; /** Missing on older servers. */ dares?: { made: number; open: number; play: number; beat: number }; sources: [string, number][] }
/** What the bot needs from the outside world. */
export interface Backend {
  /** `start` is the invitation the player came with, if any. */
  touch(id: string, name: string, lang: string, src: string, start: string): void;
  stats(): Promise<Stats | null>;
  /** Erases the player on the game server. */
  forget(id: string): Promise<boolean>;
  admin(): string;
  setAdmin(id: string): void;
}
export const isRu = (lang: string) => /^(ru|uk|be|kk|ky|uz|tg|hy|az)/.test(lang);

export class Bot {
  /** Between attempts to reach Telegram, ms. */
  pause = 4000;
  private token: string; private api: Backend; private claim: string;
  constructor(token: string, api: Backend, claim: string) { this.token = token; this.api = api; this.claim = claim; }

  private async call<T>(method: string, body: object | FormData = {}, tries = 6): Promise<T | null> {
    const form = body instanceof FormData;
    try {
      const r = await fetch(`https://api.telegram.org/bot${this.token}/${method}`, {
        method: 'POST', headers: form ? {} : { 'Content-Type': 'application/json' }, body: form ? body : JSON.stringify(body), signal: AbortSignal.timeout(65000),
      });
      const j = await r.json() as Reply<T>;
      if (j.ok) return j.result;
      if (j.error_code === 429) await sleep((j.parameters?.retry_after ?? 3) * 1000);
      // 403: the user blocked the bot, nothing to report.
      if (j.error_code !== 403) console.error(method, j.error_code, j.description);
    } catch (e) {
      const cause = (e as Error).cause as { code?: string; message?: string } | undefined, code = cause?.code ?? (e as Error).name;
      // The request never left this machine, so repeating it cannot send anything twice.
      // A handshake cut by a proxy fails at once and often works the next moment, so it costs half a try and a short pause.
      const cut = /before secure TLS connection/.test(cause?.message ?? '');
      if (tries > 1 && (cut || (method !== 'getUpdates' && /CONNECT_TIMEOUT|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ENETUNREACH/.test(code)))) { await sleep(cut ? this.pause / 8 : this.pause); return this.call(method, body, tries - (cut ? 0.5 : 1)); }
      console.error(new Date().toISOString().slice(0, 16), method, code);
    }
    return null;
  }

  async start() {
    const cmd = (ru: boolean) => [
      { command: 'start', description: ru ? 'Играть' : 'Play' },
      { command: 'duel', description: ru ? 'Дуэль с другом' : 'Duel a friend' },
      { command: 'help', description: ru ? 'Как играть' : 'How to play' },
      { command: 'support', description: ru ? 'Написать разработчику' : 'Contact the developer' },
      { command: 'privacy', description: ru ? 'Конфиденциальность и условия' : 'Privacy and terms' },
    ];
    await this.call('setMyCommands', { commands: cmd(false) });
    await this.call('setMyCommands', { commands: cmd(true), language_code: 'ru' });
    if (this.api.admin()) await this.ownerMenu(this.api.admin());
    let offset = 0;
    for (;;) {
      const list = await this.call<{ update_id: number; message?: Msg }[]>('getUpdates', { offset, timeout: 50, allowed_updates: ['message'] });
      if (!list) { await sleep(3000); continue; }
      for (const u of list) {
        offset = u.update_id + 1;
        try { if (u.message) await this.onMessage(u.message); } catch (e) { console.error('update', e); }
      }
    }
  }

  async onMessage(m: Msg) {
    // Service messages, such as a granted write permission, are not worth a greeting.
    if (!m.from || m.chat.type !== 'private' || !m.text) return;
    const id = String(m.from.id), [cmd, arg = ''] = m.text.split(/\s+/), isStart = cmd === '/start';
    const invite = isStart && /^d_[A-Z0-9]{6}$/.test(arg) ? arg.slice(2) : '';
    const dare = isStart && /^c_[A-Z0-9]{8}$/.test(arg) ? arg.slice(2) : '';
    const link = dare || (isStart && /^[dr]_[A-Z0-9]{6}$/.test(arg)) ? arg : '';
    const src = link ? 'friend' : isStart && /^[a-z0-9-]{1,24}$/.test(arg) ? arg : '';
    const name = cleanName(m.from.first_name), lang = m.from.language_code ?? 'en', ru = isRu(lang), admin = this.api.admin();
    // Someone who came to erase the record must not get a new one for asking.
    if (cmd === '/delete' || cmd === '/delete_yes') {
      if (cmd === '/delete') return void await this.send(id, ru ? 'Удалить с сервера твоё имя, рекорды, друзей и статистику? Отменить это нельзя.\n\nОтправь /delete_yes, если уверен. Чтобы стереть ещё и прогресс на телефоне, используй «Настройки» → «Удалить мои данные» в игре.' : 'Erase your name, records, friends and statistics from the server? This cannot be undone.\n\nSend /delete_yes to confirm. To erase the progress on your device too, use Settings → Delete my data in the game.');
      const ok = await this.api.forget(id);
      return void await this.send(id, ok ? (ru ? 'Готово, данные на сервере удалены.' : 'Done, your data on the server has been erased.') : (ru ? 'Сервер сейчас не отвечает. Попробуй ещё раз через минуту.' : 'The server is not responding. Please try again in a minute.'));
    }
    this.api.touch(id, name, lang, src, link);

    if (isStart && this.claim && arg === `admin_${this.claim}` && (!admin || admin === id)) {
      this.api.setAdmin(id);
      await this.ownerMenu(id);
      await this.send(id, 'Готово, админка открывается только у тебя. Она всегда под рукой: команда /admin.', this.panel());
    } else if ((cmd === '/stats' || cmd === '/admin') && id === admin) await this.send(id, this.report(await this.api.stats()), this.panel());
    else if (invite) {
      await this.send(id, ru
        ? '⚔️ <b>Тебя вызвали на дуэль!</b>\n\nОдна башня, двое липких и жижа снизу. Кто продержится дольше, тот и победил.'
        : '⚔️ <b>You have been challenged!</b>\n\nOne tower, two sticky blobs, rising goo. The last one standing wins.',
        [[{ text: ru ? '⚔️ Принять вызов' : '⚔️ Accept', web_app: { url: `${GAME}?room=${invite}` } }]]);
    } else if (dare) {
      await this.send(id, ru
        ? '🧗 <b>Тебе бросили вызов!</b>\n\nПосмотри чужой забег и поднимись выше на той же башне.'
        : '🧗 <b>You have been challenged!</b>\n\nWatch the run and climb higher in the same tower.',
        [[{ text: ru ? 'Смотреть' : 'Watch', web_app: { url: `${GAME}?dare=${dare}` } }]]);
    } else if (cmd === '/duel') {
      await this.send(id, ru
        ? '⚔️ <b>Дуэль</b>\n\nОтправь ссылку другу. Бой начнётся, как только он зайдёт.'
        : '⚔️ <b>Duel</b>\n\nSend the link to a friend. The fight starts as soon as they join.',
        [[{ text: ru ? '⚔️ Позвать друга' : '⚔️ Invite a friend', web_app: { url: `${GAME}?duel=1` } }]]);
    } else if (cmd === '/privacy' || cmd === '/terms') {
      const l = ru ? 'ru' : 'en';
      await this.send(id, ru ? 'Коротко: храним имя и игровые успехи, рекламы и слежки нет. Удалить всё: /delete, задать вопрос: /support.' : 'In short: we keep your first name and game results, with no ads and no tracking. Erase everything: /delete, ask a question: /support.', [
        [{ text: ru ? 'Политика конфиденциальности' : 'Privacy Policy', url: `${GAME}privacy.html#${l}` }], [{ text: ru ? 'Условия использования' : 'Terms of Use', url: `${GAME}terms.html#${l}` }]]);
    } else if (cmd === '/support') await this.support(id, name, m.from.username ?? '', m.text.slice(cmd.length).trim(), ru, admin);
    else if (cmd === '/help') {
      await this.send(id, ru
        ? '<b>Как играть</b>\n\n👆 Потяни назад в любом месте экрана и отпусти, как рогатку\n🧲 Капля липнет почти ко всему\n🫧 Голубой шар даёт ещё один прыжок в воздухе\n⭐ Три звезды: финиш, все капли, мало прыжков\n⚔️ В дуэли врезайся в соперника с разгона, а за 4 капли кидай кляксу'
        : '<b>How to play</b>\n\n👆 Pull back anywhere and let go, like a slingshot\n🧲 The droplet sticks to almost anything\n🫧 A cyan bubble grants one more launch in mid-air\n⭐ Three stars: finish, all drops, few launches\n⚔️ In a duel, ram your rival at speed and throw ink for 4 drops', this.menu(ru));
    } else await this.greet(id, name, ru, !!link);
  }

  private cover = '';
  private async greet(id: string, name: string, ru: boolean, gift = false) {
    const caption = ru
      ? `<b>Привет, ${esc(name)}! Это Stick With It 💧</b>\n\nТы липкая капля. Тяни, отпускай и держись за всё подряд.\n\n🏜 <b>30 уровней</b> в пяти мирах\n🌍 <b>Свободный мир</b> с кристаллами\n🧗 <b>Подъём</b> наперегонки с жижей\n⚔️ <b>Онлайн-дуэли</b> с друзьями и случайными соперниками${gift ? '\n\n🎁 Друг подарил тебе <b>сундук</b>, он уже в игре!' : ''}`
      : `<b>Hi, ${esc(name)}! This is Stick With It 💧</b>\n\nYou are a sticky droplet. Pull, let go and hold on to everything.\n\n🏜 <b>30 levels</b> across five worlds\n🌍 <b>Free world</b> full of crystals\n🧗 <b>Climb</b> away from the rising goo\n⚔️ <b>Online duels</b> with friends and strangers${gift ? '\n\n🎁 Your friend has sent you a <b>chest</b>, it is waiting in the game!' : ''}`;
    const f = new FormData();
    for (const [k, v] of Object.entries({ chat_id: id, caption, parse_mode: 'HTML', reply_markup: JSON.stringify({ inline_keyboard: this.menu(ru) }) })) f.set(k, v);
    // Telegram cannot download from the game host, so the picture is uploaded once and then reused by id.
    const file = this.cover ? null : await readFile(process.env.COVER ?? './cover.jpg').catch(() => null);
    if (!this.cover && !file) return this.send(id, caption, this.menu(ru));
    if (file) f.set('photo', new Blob([file], { type: 'image/jpeg' }), 'cover.jpg'); else f.set('photo', this.cover);
    const m = await this.call<{ photo: { file_id: string }[] }>('sendPhoto', f);
    if (m) this.cover = m.photo.at(-1)!.file_id;
    else { this.cover = ''; await this.send(id, caption, this.menu(ru)); }
  }
  private menu(ru: boolean): Button[][] {
    const text = encodeURIComponent(ru ? 'Липкая капля против гравитации. Попробуй пройти!' : 'A sticky droplet versus gravity. Give it a try!');
    return [
      [{ text: ru ? '▶️ Играть' : '▶️ Play', web_app: { url: GAME } }],
      [{ text: ru ? '⚔️ Онлайн-дуэль' : '⚔️ Online duel', web_app: { url: `${GAME}?duel=1` } }],
      [{ text: ru ? '💌 Поделиться игрой' : '💌 Share the game', url: `https://t.me/share/url?url=${encodeURIComponent(`https://t.me/${BOT}?startapp=share`)}&text=${text}` }],
    ];
  }
  private send(id: string, text: string, kb: Button[][] = []) {
    return this.call('sendMessage', { chat_id: id, text, parse_mode: 'HTML', reply_markup: { inline_keyboard: kb } });
  }

  /** Resolves to false when the friend has never started, or has blocked, the bot. */
  async challenge(to: string, from: string, code: string, waiting: boolean, ru: boolean): Promise<boolean> {
    const n = `<b>${esc(from)}</b>`;
    const text = waiting ? (ru ? `⚔️ ${n} уже в комнате и ждёт тебя!` : `⚔️ ${n} is in the room, waiting for you!`) : (ru ? `⚔️ ${n} вызывает тебя на дуэль!` : `⚔️ ${n} challenges you to a duel!`);
    return !!await this.send(to, text, [[{ text: ru ? '⚔️ В бой' : '⚔️ Fight', web_app: { url: `${GAME}?room=${code}` } }]]);
  }

  /** Short news from the game, including both sides of a friend request. */
  async note(kind: 'pal' | 'accepted' | 'ref' | 'seek', to: string, from: string, ru: boolean): Promise<boolean> {
    const n = `<b>${esc(from)}</b>`, [text, button, page] = {
      pal: ru ? [`🤝 ${n} хочет дружить!`, '🤝 Ответить', '?duel=1'] : [`🤝 ${n} wants to be friends!`, '🤝 Answer', '?duel=1'],
      accepted: ru ? [`🤝 Заявка принята! ${n} теперь в списке твоих друзей.\n\nКак насчёт дуэли?`, '⚔️ К дуэлям', '?duel=1'] : [`🤝 ${n} accepted your friend request!\n\nChallenge your new friend to a duel.`, '⚔️ Duels', '?duel=1'],
      ref: ru ? [`🎁 ${n} уже в игре! Сундук и 200 капель ждут тебя.`, '🎁 Забрать', '?gift=1'] : [`🎁 ${n} is in the game! A chest and 200 drops are waiting for you.`, '🎁 Collect', '?gift=1'],
      seek: ru ? [`⚔️ ${n} прямо сейчас ищет соперника.`, '⚔️ В бой', '?duel=find'] : [`⚔️ ${n} is looking for a rival right now.`, '⚔️ Fight', '?duel=find'],
    }[kind];
    return !!await this.send(to, text, [[{ text: button, web_app: { url: GAME + page } }]]);
  }

  /** Tells the owner who has just joined. */
  async news({ fresh, more, users }: NewsMsg): Promise<boolean> {
    const admin = this.api.admin(), all = fresh.length + more;
    if (!admin || !fresh.length) return false;
    const who = fresh.map((u) => `<a href="tg://user?id=${u.id}">${esc(u.name)}</a>${u.un ? ` @${esc(u.un)}` : ''}\n${esc(source(u.src))} · ${u.plat ? esc(plat(u.plat)) : 'пока только в боте'}${u.lang === 'en' ? ' · не на русском' : ''}`);
    return !!await this.send(admin, [`🆕 <b>${all > 1 ? `Новые игроки: ${all}` : 'Новый игрок'}</b>`, ...who, ...(more ? [`и ещё ${more}`] : []), `Всего игроков: ${users}`].join('\n\n'), this.panel());
  }

  private asked = new Map<string, number>();
  /** Passes a question to the owner; the bot itself keeps nothing. */
  private async support(id: string, name: string, nick: string, text: string, ru: boolean, admin: string) {
    if (!text) return void await this.send(id, ru ? 'Напиши вопрос в том же сообщении, например:\n<code>/support не открывается уровень 5</code>' : 'Put your question in the same message, for example:\n<code>/support level 5 does not open</code>');
    if (Date.now() - (this.asked.get(id) ?? 0) < 60_000) return void await this.send(id, ru ? 'Прошлое сообщение уже передано. Следующее можно отправить через минуту.' : 'Your last message has been passed on. You can send another one in a minute.');
    const sent = admin && await this.send(admin, `💬 <b>${esc(name)}</b>${nick ? ` @${esc(nick)}` : ''} (<a href="tg://user?id=${id}">${id}</a>)\n\n${esc(text.slice(0, 1500))}`);
    if (sent) this.asked.set(id, Date.now());
    await this.send(id, sent ? (ru ? 'Передал разработчику. Он ответит тебе в личные сообщения.' : 'Passed on to the developer, who will answer you in a private message.') : (ru ? 'Сейчас не получилось передать сообщение. Попробуй позже.' : 'The message could not be delivered now. Please try later.'));
  }
  private panel(): Button[][] { return [[{ text: '📊 Открыть админку', web_app: { url: `${GAME}admin.html` } }]]; }
  /** Only the owner sees /admin in the command list. */
  private ownerMenu(id: string) {
    return this.call('setMyCommands', { scope: { type: 'chat', chat_id: Number(id) }, commands: [
      { command: 'admin', description: 'Статистика по игрокам' }, { command: 'start', description: 'Играть' }, { command: 'duel', description: 'Дуэль с другом' }, { command: 'help', description: 'Как играть' },
    ] });
  }
  private report(s: Stats | null) {
    if (!s) return 'Игровой сервер сейчас не отвечает.';
    return [
      `<b>Игроков: ${s.users}</b>`, `Новых за сутки: ${s.fresh}`, `Активных за сутки: ${s.active}`, `Дуэлей сыграно: ${s.duels}`,
      ...(s.dares ? [`Вызовы: отправлено ${s.dares.made}, открыто ${s.dares.open}, сыграно ${s.dares.play}, побито ${s.dares.beat}`] : []),
      '', '<b>Откуда пришли</b>', ...s.sources.map(([k, n]) => `${esc(k || 'без метки')}: ${n}`),
    ].join('\n');
  }
}
