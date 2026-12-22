/** Owner's dashboard. The server answers only to the owner's signed Telegram account. */
import './admin.css';
import { LEVEL_COUNT, daily, finished, funnel, retention, sources } from './stats.ts';
import type { Day } from './stats.ts';
import type { AdminData, AdminUser } from './types.ts';

const app = document.getElementById('app')!, tip = document.getElementById('tip')!;
const tg = (window as unknown as { Telegram?: { WebApp?: { initData: string; ready(): void; expand(): void; setHeaderColor?(c: string): void; openTelegramLink(u: string): void } } }).Telegram?.WebApp;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (n: number) => n.toLocaleString('ru-RU');
const share = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');
const date = (day: number) => new Date(day * 86400_000).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const plural = (n: number, a: string, b: string, c: string) => { const m = n % 100, k = n % 10; return m > 10 && m < 20 ? c : k === 1 ? a : k > 1 && k < 5 ? b : c; };
const SRC: Record<string, string> = { '': 'Без метки', app: 'Прямой вход', friend: 'Позвал друг', share: 'Кнопка «Поделиться»', story: 'Сторис', tiktok: 'TikTok', reels: 'Reels', shorts: 'Shorts', vk: 'VK Клипы', chats: 'Чаты', channel: 'Канал' };
const PLAT: Record<string, string> = { ios: 'iPhone', android: 'Android', android_x: 'Android', tdesktop: 'Компьютер', macos: 'Mac', web: 'Браузер', weba: 'Браузер', webk: 'Браузер' };
const WORLDS = ['Каньон', 'Джунгли', 'Ледник', 'Фабрика', 'Космос'];
const src = (s: string) => SRC[s] ?? s, plat = (s: string) => PLAT[s] ?? (s || 'неизвестно');
const span = (sec: number) => (sec < 60 ? `${Math.round(sec)} с` : sec < 3600 ? `${Math.round(sec / 60)} мин` : `${Math.floor(sec / 3600)} ч ${Math.round((sec % 3600) / 60)} мин`);
function ago(ms: number, now: number) {
  const m = Math.floor((now - ms) / 60000);
  if (m < 1) return 'только что';
  if (m < 60) return `${m} мин назад`;
  if (m < 1440) return `${Math.floor(m / 60)} ч назад`;
  const d = Math.floor(m / 1440);
  return `${d} ${plural(d, 'день', 'дня', 'дней')} назад`;
}

let data: AdminData | null = null, period = 30, sort = 'seen', from = '*', query = '', open = '', limit = 40, failed = '';

async function load() {
  try {
    const r = await fetch('/api/stick/admin', { headers: { Authorization: `tma ${tg?.initData ?? ''}` } });
    if (r.status === 403) { failed = 'closed'; } else if (!r.ok) throw new Error(String(r.status)); else { data = await r.json() as AdminData; failed = ''; }
  } catch { failed = 'net'; }
  render();
}

/* ───────────── charts ───────────── */

/** Round axis top whose half is a clean number too. */
function top(v: number) { let k = 1; for (;;) { for (const m of [1, 2, 3, 4, 6, 8]) if (m * k >= v) return Math.max(m * k, 4); k *= 10; } }
function axis(max: number) { return [max, max / 2, 0].map((v) => `<i style="bottom:${(v / max) * 100}%"><span>${num(v)}</span></i>`).join(''); }
/** Columns with a shared axis; `parts` are stacked bottom to top. */
function columns(rows: { tip: string; label: string; parts: [cls: string, value: number][] }[], max: number, gapAfter = 0) {
  return `<div class="plot"><div class="grid">${axis(max)}</div><div class="cols">${rows.map((r, i) => `<div class="col${gapAfter && i % gapAfter === gapAfter - 1 ? ' last' : ''}" tabindex="0" data-tip="${esc(r.tip)}"><div class="stack">${r.parts.filter(([, v]) => v > 0).reverse().map(([c, v]) => `<b class="${c}" style="height:${(v / max) * 100}%"></b>`).join('')}</div><small>${r.label}</small></div>`).join('')}</div></div>`;
}
const table = (head: string[], rows: (string | number)[][]) => `<details><summary>Таблицей</summary><div class="wide"><table><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table></div></details>`;

function activity(rows: Day[]) {
  const max = top(Math.max(...rows.map((r) => r.fresh + r.back))), step = Math.ceil(rows.length / 5);
  return `<section><h2>Игроки по дням</h2><p class="legend"><span><b class="back"></b>вернулись</span><span><b class="fresh"></b>новые</span></p>
    ${columns(rows.map((r, i) => ({ tip: `${date(r.day)}\nвсего ${r.fresh + r.back}\nвернулись ${r.back}\nновые ${r.fresh}\nдуэлей ${r.duels}`, label: (rows.length - 1 - i) % step === 0 ? date(r.day) : '', parts: [['back', r.back], ['fresh', r.fresh]] })), max)}
    ${table(['День', 'Вернулись', 'Новые', 'Дуэли', 'Минут в игре'], [...rows].reverse().map((r) => [date(r.day), r.back, r.fresh, r.duels, num(r.minutes)]))}</section>`;
}

function levels(users: AdminUser[]) {
  const f = funnel(users), known = users.filter((u) => u.lv > 0 || u.jumps > 0).length, max = top(Math.max(...f, known));
  // The steepest loss between neighbours, once there are enough people to speak of one.
  let worst = -1, loss = 0;
  f.forEach((n, i) => { const before = i ? f[i - 1] : known; if (before >= 5 && before - n > loss) { loss = before - n; worst = i; } });
  return `<section><h2>Где останавливаются</h2><p class="sub">Сколько игроков прошли каждый уровень${worst >= 0 ? `. Больше всего теряется на <strong>уровне ${worst + 1}</strong>: ${loss} из ${worst ? f[worst - 1] : known}` : ''}</p>
    ${columns(f.map((n, i) => ({ tip: `Уровень ${i + 1}, ${WORLDS[Math.floor(i / 6)]}\nпрошли ${n}\nиз прошедших прошлый: ${share(n, i ? f[i - 1] : known)}`, label: i % 6 === 0 || i === LEVEL_COUNT - 1 ? String(i + 1) : '', parts: [['back', n]] })), max, 6)}
    ${table(['Уровень', 'Прошли', 'Доля от прошлого'], f.map((n, i) => [i + 1, n, share(n, i ? f[i - 1] : known)]))}</section>`;
}

function origins(users: AdminUser[]) {
  const s = sources(users), max = Math.max(1, ...s.map((q) => q.users));
  return `<section><h2>Откуда приходят</h2><p class="sub">Хороший источник тот, откуда возвращаются, а не просто заходят</p><div class="wide"><table class="src"><tr><th>Источник</th><th>Игроки</th><th>Вернулись</th><th>Дуэли</th><th>Время</th></tr>
    ${s.map((q) => `<tr><td>${esc(src(q.src))}<div class="hbar"><b style="width:${(q.users / max) * 100}%"></b></div></td><td>${q.users}</td><td>${share(q.again, q.users)}</td><td>${share(q.duelists, q.users)}</td><td>${q.minutes} мин</td></tr>`).join('')}</table></div></section>`;
}

/* ───────────── players ───────────── */

const SORTS: Record<string, [string, (a: AdminUser, b: AdminUser) => number]> = {
  seen: ['Недавно были', (a, b) => +b.on - +a.on || b.seen - a.seen], fresh: ['Сначала новые', (a, b) => b.at - a.at], time: ['Больше времени', (a, b) => b.time - a.time],
  level: ['Больше уровней', (a, b) => finished(b) - finished(a)], duel: ['Больше дуэлей', (a, b) => b.wins + b.losses - a.wins - a.losses], days: ['Больше дней', (a, b) => b.days.length - a.days.length],
};
function player(u: AdminUser, d: AdminData) {
  const on = open === u.id, strip = Array.from({ length: 30 }, (_, i) => d.today - 29 + i);
  const fact = (k: string, v: string) => `<div><small>${k}</small>${v}</div>`;
  return `<div class="user${on ? ' open' : ''}"><button data-user="${esc(u.id)}" aria-expanded="${on}"><span class="ava">${esc([...u.name][0] ?? '?')}${u.on ? '<i title="в игре"></i>' : ''}</span><span class="who"><b>${esc(u.name)}</b><small>${esc(src(u.src))} · ${esc(plat(u.plat))}</small></span><span class="when">${u.on ? 'в игре' : ago(u.seen, d.now)}<small>${finished(u)} ур. · ${span(u.time)}</small></span></button>
    ${on ? `<div class="more"><div class="facts">${fact('Первый вход', new Date(u.at).toLocaleDateString('ru-RU'))}${fact('Дней в игре', num(u.days.length))}${fact('Запусков', num(u.opens))}${fact('Время', span(u.time))}${fact('Уровни', `${finished(u)} из ${LEVEL_COUNT}`)}${fact('Звёзды', `${u.stars} из 90`)}${fact('Рекорд подъёма', `${num(u.best)} м`)}${fact('Дуэли', `${u.wins} : ${u.losses}`)}${fact('Капли', num(u.drops))}${fact('Прыжков', num(u.jumps))}${fact('Лопнул', num(u.pops))}${fact('Язык', u.lang === 'ru' ? 'русский' : 'другой')}</div>
      <p class="sub">Последние 30 дней</p><div class="strip">${strip.map((q) => `<i class="${u.days.includes(q) ? 'on' : ''}" title="${date(q)}${u.days.includes(q) ? ': заходил(а)' : ''}"></i>`).join('')}</div>
      ${u.friends.length ? `<p class="sub">Друзья: ${esc(u.friends.join(', '))}</p>` : ''}${u.un ? `<button class="link" data-write="${esc(u.un)}">Написать @${esc(u.un)}</button>` : ''}</div>` : ''}</div>`;
}
function people(d: AdminData) {
  const q = query.trim().toLowerCase(), list = d.users.filter((u) => (from === '*' || u.src === from) && (!q || u.name.toLowerCase().includes(q) || u.un.toLowerCase().includes(q.replace('@', '')) || u.id === q)).sort(SORTS[sort][1]);
  return `<p class="sub">${num(list.length)} ${plural(list.length, 'игрок', 'игрока', 'игроков')}</p>${list.slice(0, limit).map((u) => player(u, d)).join('') || '<p class="empty">Никого не нашлось</p>'}${list.length > limit ? '<button class="link" data-more>Показать ещё</button>' : ''}`;
}

/* ───────────── page ───────────── */

function render() {
  if (!data) {
    app.innerHTML = failed === 'closed' ? `<div class="empty"><h1>Доступ только владельцу</h1><p>${tg?.initData ? 'Открой ссылку администратора в боте, затем отправь команду /admin.' : 'Открой админку из бота командой /admin.'}</p></div>` : '<div class="empty"><h1>Нет связи с сервером</h1><button class="link" data-reload>Повторить</button></div>';
    return;
  }
  const d = data, rows = daily(d, period), t = daily(d, 2), now = t[1], was = t[0], d1 = retention(d.users, d.today, 1), d7 = retention(d.users, d.today, 7), playing = now.fresh + now.back;
  const tile = (name: string, v: string, sub: string) => `<div class="tile"><small>${name}</small><b>${v}</b><span>${sub}</span></div>`;
  app.innerHTML = `<header><h1>Stick With It</h1><button class="link" data-reload>Обновить</button></header>
    ${failed ? '<p class="warn">Сервер не ответил, показаны прошлые данные</p>' : ''}
    <div class="tiles">
      ${tile('Сейчас в игре', num(d.users.filter((u) => u.on).length), 'обновляется само')}
      ${tile('Играли сегодня', num(playing), `вчера ${num(was.fresh + was.back)}`)}
      ${tile('Новые сегодня', num(now.fresh), `всего ${num(d.users.length)}`)}
      ${tile('Дуэли сегодня', num(now.duels), `всего ${num(d.duels)}`)}
      ${tile('Вернулись на 2-й день', share(d1.back, d1.of), d1.of ? `${d1.back} из ${d1.of}` : 'нужно 2 дня данных')}
      ${tile('Вернулись через неделю', share(d7.back, d7.of), d7.of ? `${d7.back} из ${d7.of}` : 'нужно 8 дней данных')}
      ${tile('Время за сегодня', playing ? span((now.minutes * 60) / playing) : '—', 'в среднем на игрока')}
      ${tile('Сыграли хоть одну дуэль', share(d.users.filter((u) => u.wins + u.losses > 0).length, d.users.length), 'из всех игроков')}
    </div>
    <div class="seg" role="group" aria-label="Период">${[7, 30, 90].map((p) => `<button data-period="${p}" aria-pressed="${p === period}">${p} дней</button>`).join('')}</div>
    ${activity(rows)}${levels(d.users)}${origins(d.users)}
    <section><h2>Игроки</h2><div class="tools"><input type="search" id="q" placeholder="Имя или @ник" value="${esc(query)}" aria-label="Поиск игрока">
      <select id="sort" aria-label="Порядок">${Object.entries(SORTS).map(([k, [n]]) => `<option value="${k}" ${k === sort ? 'selected' : ''}>${n}</option>`).join('')}</select>
      <select id="from" aria-label="Источник"><option value="*">Все источники</option>${sources(d.users).map((s) => `<option value="${esc(s.src)}" ${s.src === from ? 'selected' : ''}>${esc(src(s.src))}</option>`).join('')}</select></div><div id="list">${people(d)}</div></section>
    <p class="foot">Дни считаются по Москве. Время в игре, прогресс и тип телефона копятся с 22 декабря 2026.</p>`;
}
const list = () => { const l = document.getElementById('list'); if (l && data) l.innerHTML = people(data); };

app.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('button');
  if (!b) return;
  if ('reload' in b.dataset) { b.textContent = 'Обновляю…'; void load(); }
  if (b.dataset.period) { period = +b.dataset.period; render(); }
  if (b.dataset.user) { open = open === b.dataset.user ? '' : b.dataset.user; list(); }
  if ('more' in b.dataset) { limit += 60; list(); }
  if (b.dataset.write) tg?.openTelegramLink(`https://t.me/${b.dataset.write}`);
});
app.addEventListener('input', (e) => {
  const i = e.target as HTMLInputElement;
  if (i.id === 'q') query = i.value; else if (i.id === 'sort') sort = i.value; else if (i.id === 'from') from = i.value; else return;
  limit = 40; list();
});

function hint(e: Event) {
  const c = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]');
  tip.hidden = !c;
  if (!c) return;
  tip.textContent = c.dataset.tip!;
  const r = c.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = `${Math.min(innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2))}px`;
  tip.style.top = `${Math.max(8, r.top - h - 6)}px`;
}
for (const t of ['pointermove', 'pointerdown', 'focusin']) document.addEventListener(t, hint);
addEventListener('scroll', () => { tip.hidden = true; }, { passive: true });

tg?.ready(); tg?.expand(); tg?.setHeaderColor?.('#0d222b');
void load();
// Refreshing must not take the keyboard away in the middle of a search.
setInterval(() => { if (!document.hidden && document.activeElement?.tagName !== 'INPUT' && !document.querySelector('details[open]')) { const y = scrollY; void load().then(() => scrollTo(0, y)); } }, 30000);
