/** All menus and the HUD. Plain DOM on top of the canvas; every string here is static or numeric. */
import { sound } from '../audio/audio.ts';
import type { Game } from '../game/game.ts';
import { LEVELS, PER_WORLD, WORLDS } from '../game/levels.ts';
import { ACHS, checkAchievements, finishLevel, parOf, persist, save, starsOf, today, totalStars, unlocked } from '../game/store.ts';
import { guardClose, haptic, setBack, setHaptics, share, userLang } from '../platform/telegram.ts';
import { BIOMES } from '../render/atlas.ts';
import { HATS, SKINS } from '../render/blob.ts';

const I = {
  play: '<svg viewBox="0 0 24 24"><path class="f" d="M7 4.5v15c0 1 1 1.500 1.900 1l12-7.500c.8-.500.8-1.500 0-2l-12-7.500C8 3 7 3.500 7 4.500z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M8.500 5.500v13M15.500 5.500v13" stroke-width="4.500"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" stroke-width="3.600"/></svg>',
  home: '<svg viewBox="0 0 24 24"><path d="M4 11.500L12 4.500l8 7M6.500 10v9h11v-9"/></svg>',
  again: '<svg viewBox="0 0 24 24"><path d="M19 12a7 7 0 1 1-2.200-5.100M19.500 3.500v4.500H15"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M5 12h13M12.500 6l6 6-6 6" stroke-width="3.400"/></svg>',
  shop: '<svg viewBox="0 0 24 24"><path d="M4 9h16l-1.300 10.500H5.300zM8.500 9a3.500 3.500 0 0 1 7 0"/></svg>',
  cup: '<svg viewBox="0 0 24 24"><path d="M7.500 4.500h9v5a4.500 4.500 0 0 1-9 0zM7.500 6H4.500c0 3 1 4.500 3.300 4.800M16.500 6h3c0 3-1 4.500-3.300 4.800M12 14v4M8.500 19.500h7"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.200"/><path d="M12 3.500v3M12 17.500v3M3.500 12h3M17.500 12h3M6 6l2.100 2.100M15.900 15.900L18 18M18 6l-2.100 2.100M8.100 15.900L6 18"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="M5.500 12.500L12 6l6.500 6.500M5.500 19L12 12.500 18.500 19" stroke-width="3.400"/></svg>',
  globe: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.500"/><path d="M3.500 12h17M12 3.500c5 5 5 12 0 17M12 3.500c-5 5-5 12 0 17"/></svg>',
  send: '<svg viewBox="0 0 24 24"><path d="M20.500 4L3.500 11l6.500 2.500L13 20z M10 13.500l4-4"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="5.500" y="11" width="13" height="8.500" rx="2"/><path d="M8.500 11V8a3.500 3.500 0 0 1 7 0v3"/></svg>',
};
const GEM = '<img src="./assets/gem.webp" alt="">', STAR = '<img src="./assets/star.webp" alt="">', CRYSTAL = '<img src="./assets/crystal.webp" alt="">';
const WORLD_BG = ['#d98247', '#2f7560', '#4f9cc4', '#75486a', '#4f3c78'];
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

export class UI {
  private root = document.getElementById('ui')!;
  private toasts = document.createElement('div');
  private screen = document.createElement('div');
  private g: Game;
  private lang: 'ru' | 'en' = 'en';
  private actions = new Map<string, () => void>();
  private daily = false;

  constructor(game: Game) {
    this.g = game;
    this.toasts.id = 'toasts';
    this.root.append(this.screen, this.toasts);
    this.root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-a]');
      if (!b || (b as HTMLButtonElement).disabled) return;
      sound.unlock(); sound.play('tap'); haptic('select');
      this.actions.get(b.dataset.a!)?.();
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.g.mode !== 'menu') { if (this.g.paused) this.resume(); else this.pause(); }
      if (e.key.toLowerCase() === 'r' && this.g.mode === 'level' && !this.g.paused && !this.g.sim.won) this.g.restart();
    });
    document.addEventListener('visibilitychange', () => {
      sound.suspend(document.hidden);
      if (document.hidden && this.g.mode !== 'menu' && !this.g.paused && !this.g.sim.won && !this.g.sim.dead) this.pause();
    });
    game.hooks = {
      hud: () => this.hud(),
      win: (gems, launches, ms) => this.win(gems, launches, ms),
      climbEnd: (m, gems) => this.climbEnd(m, gems),
      toast: (ru, en) => this.toast(this.t(ru, en)),
      crystal: (n) => { this.toast(`${this.t('Кристалл', 'Crystal')} №${n}  +25`, CRYSTAL); this.achievements(); },
    };
    this.applySettings();
  }

  private t(ru: string, en: string) { return this.lang === 'ru' ? ru : en; }
  applySettings() {
    this.lang = save.set.lang || (/^(ru|uk|be|kk|ky|uz|tg|hy|az)/.test(userLang()) ? 'ru' : 'en');
    document.documentElement.lang = this.lang;
    this.g.lang = this.lang;
    sound.snd = save.set.snd; sound.mus = save.set.mus; sound.apply(); setHaptics(save.set.vib);
  }

  private show(html: string, cls: string, acts: Record<string, () => void>, back: (() => void) | null) {
    this.screen.className = 'screen ' + cls;
    this.screen.innerHTML = html;
    // Restart the entry animation even when one screen replaces another.
    this.screen.style.animation = 'none'; void this.screen.offsetWidth; this.screen.style.animation = '';
    this.actions = new Map(Object.entries(acts));
    setBack(back);
  }
  toast(text: string, icon = '') {
    const d = document.createElement('div');
    d.className = 'toast'; d.innerHTML = `${icon}<span>${text}</span>`;
    this.toasts.append(d);
    setTimeout(() => d.remove(), 2900);
  }
  private achievements() {
    checkAchievements().forEach((a, i) => setTimeout(() => { this.toast(`${this.t(a.ru, a.en)}  +${a.prize}`, STAR); sound.play('star', 1); }, 500 + i * 900));
  }
  private wallet() { return `<span class="chip">${GEM}${save.drops}</span>`; }
  private header(title: string) { return `<div class="bar"><button class="btn teal ico" data-a="back" aria-label="${this.t('Назад', 'Back')}">${I.back}</button><h2>${title}</h2>${this.wallet()}</div>`; }

  /* ───────────── menu ───────────── */

  menu(fresh = true) {
    if (fresh || this.g.mode !== 'menu') this.g.playMenu();
    guardClose(false);
    const next = this.nextLevel(), logo = ['Stick', 'With It'].map((w, j) => [...w].map((c, i) => (c === ' ' ? ' ' : `<span style="animation-delay:${-(i + j * 5) * 0.23}s">${c}</span>`)).join('')).join('<br>');
    const gift = save.gift[0] !== today();
    this.show(`
      <div class="bar">${this.wallet()}<span class="chip">${STAR}${totalStars()}</span><span class="grow"></span>${gift ? `<button class="gift" data-a="gift" aria-label="${this.t('Подарок дня', 'Daily gift')}"><img src="./assets/chest.webp" alt=""></button>` : ''}</div>
      <h1 class="logo">${logo}</h1><div class="grow"></div>
      <div class="menu">
        <button class="btn blue big wide pop" data-a="play">${I.play}<span>${this.t('Играть', 'Play')}<small>${next + 1}. ${this.t(LEVELS[next].ru, LEVELS[next].en)}</small></span></button>
        <div class="pair">
          <button class="btn pop" style="animation-delay:.06s" data-a="climb">${I.up}<span>${this.t('Подъём', 'Climb')}<small>${save.climb ? save.climb + this.t(' м', ' m') : this.t('бесконечный', 'endless')}</small></span></button>
          <button class="btn pop" style="animation-delay:.12s" data-a="free">${I.globe}<span>${this.t('Свободный<br>мир', 'Free world')}</span></button>
        </div>
        <div class="row">
          <button class="btn teal ico pop" style="animation-delay:.18s" data-a="levels" aria-label="${this.t('Уровни', 'Levels')}"><img src="./assets/star.webp" alt="" height="26"></button>
          <button class="btn teal ico pop" style="animation-delay:.22s" data-a="shop" aria-label="${this.t('Гардероб', 'Wardrobe')}">${I.shop}</button>
          <button class="btn teal ico pop" style="animation-delay:.26s" data-a="ach" aria-label="${this.t('Достижения', 'Achievements')}">${I.cup}</button>
          <button class="btn teal ico pop" style="animation-delay:.3s" data-a="set" aria-label="${this.t('Настройки', 'Settings')}">${I.gear}</button>
        </div>
      </div>`, 'clear', {
      play: () => this.level(next), climb: () => this.climbMenu(), free: () => this.free(), levels: () => this.levels(),
      shop: () => this.shop('skin'), ach: () => this.ach(), set: () => this.settings(() => this.menu(false)), gift: () => this.gift(),
    }, null);
  }
  private nextLevel() { let i = 0; while (i < LEVELS.length - 1 && save.lv[i]) i++; return i; }

  private gift() {
    const d = today(), streak = save.gift[0] === d - 1 ? Math.min(save.gift[1] + 1, 7) : 1, prize = 10 + streak * 10;
    save.gift = [d, streak]; save.drops += prize; persist();
    sound.play('crystal'); haptic('success');
    this.show(`<div class="panel"><h2>${this.t('Подарок дня', 'Daily gift')}</h2><img src="./assets/chest.webp" alt="" style="width:150px;margin:auto" class="gift"><div class="huge">+${prize}</div>
      <p>${this.t(`День ${streak} из 7. Завтра будет больше!`, `Day ${streak} of 7. More tomorrow!`)}</p><button class="btn blue" data-a="ok">${this.t('Забрать', 'Collect')}</button></div>`, 'shade center', { ok: () => this.menu(false) }, () => this.menu(false));
  }

  levels() {
    const stars = (i: number) => `<span class="st">${[0, 1, 2].map((k) => `<img src="./assets/star.webp" alt="" class="${k < starsOf(i) ? '' : 'no'}">`).join('')}</span>`;
    const now = this.nextLevel(), acts: Record<string, () => void> = { back: () => this.menu(this.g.mode !== 'menu') };
    LEVELS.forEach((_, i) => { acts['l' + i] = () => this.level(i); });
    this.show(this.header(this.t('Уровни', 'Levels')) + `<div class="scroll">${WORLDS.map((w, k) => {
      const ids = Array.from({ length: PER_WORLD }, (_, j) => k * PER_WORLD + j);
      return `<section class="world" style="--w:${WORLD_BG[k]};--e:url(./assets/edge_${BIOMES[k]}.webp)"><header><div><h3>${this.t(w.ru, w.en)}</h3><p>${this.t(w.subRu, w.subEn)}</p></div><span class="sum">${STAR}${ids.reduce((s, i) => s + starsOf(i), 0)}/18</span></header>
      <div class="grid6">${ids.map((i) => (unlocked(i) ? `<button class="lv ${i === now ? 'now' : ''}" data-a="l${i}">${i + 1}${stars(i)}</button>` : `<button class="lv" disabled aria-label="${i + 1}">${I.lock}</button>`)).join('')}</div></section>`;
    }).join('')}</div>`, 'solid', acts, acts.back);
    this.screen.querySelector('.now')?.closest('.world')?.scrollIntoView({ block: 'center' });
  }

  private shop(tab: 'skin' | 'hat') {
    const atlas = this.g.gl.atlas, acts: Record<string, () => void> = { back: () => this.menu(false), skin: () => this.shop('skin'), hat: () => this.shop('hat') };
    const list = tab === 'skin' ? SKINS : HATS, worn = tab === 'skin' ? save.skin : save.hat;
    const cards = list.map((s, i) => {
      const own = s.price === 0 || save.own.includes(tab + ':' + s.id), on = worn === s.id;
      acts['b' + i] = () => {
        if (!own) {
          if (save.drops < s.price) { sound.play('deny'); haptic('error'); this.toast(this.t(`Не хватает ${s.price - save.drops}`, `${s.price - save.drops} more needed`), GEM); return; }
          save.drops -= s.price; save.own.push(tab + ':' + s.id); sound.play('buy'); haptic('success');
        }
        if (tab === 'skin') save.skin = s.id; else save.hat = s.id;
        persist();
        const y = this.screen.querySelector('.scroll')!.scrollTop;
        this.shop(tab);
        this.screen.querySelector('.scroll')!.scrollTop = y;
      };
      const pic = 'fx' in s ? `<div class="face ${s.fx === 'rainbow' ? 'rb' : ''}" style="--a:${hex(s.a)};--b:${hex(s.b)}"></div>` : `<div class="hatpic">${s.id ? `<img src="${atlas.icon('hat_' + s.id)}" alt="">` : '—'}</div>`;
      return `<button class="good ${on ? 'on' : ''}" data-a="b${i}">${pic}${this.t(s.ru, s.en)}<span class="cost ${own ? 'has' : ''}">${on ? this.t('надето', 'wearing') : own ? this.t('надеть', 'wear') : GEM + s.price}</span></button>`;
    }).join('');
    this.show(this.header(this.t('Гардероб', 'Wardrobe')) + `<div class="tabs"><button class="${tab === 'skin' ? 'on' : ''}" data-a="skin">${this.t('Цвета', 'Colours')}</button><button class="${tab === 'hat' ? 'on' : ''}" data-a="hat">${this.t('Шапки', 'Hats')}</button></div><div class="scroll goods">${cards}</div>`, 'solid', acts, acts.back);
  }

  private ach() {
    const back = () => this.menu(false);
    this.show(this.header(this.t('Достижения', 'Achievements')) + `<div class="scroll">${ACHS.map((a) => `<div class="item ${save.ach.includes(a.id) ? '' : 'off'}">${STAR}<div>${this.t(a.ru, a.en)}<small>${this.t(a.dru, a.den)}</small></div><span class="cost">+${a.prize}</span></div>`).join('')}
      <div class="item"><div>${this.t('Прыжков', 'Launches')}<small>${this.t('Лопнул', 'Pops')}: ${save.stat.deaths} · ${this.t('капель собрано', 'drops collected')}: ${save.stat.gems}</small></div><span>${save.stat.launch}</span></div></div>`, 'solid', { back }, back);
  }

  private settings(back: () => void) {
    const row = (k: 'snd' | 'mus' | 'vib' | 'inv', ru: string, en: string, dru = '', den = '') => `<button class="item" data-a="${k}" role="switch" aria-checked="${save.set[k]}" style="text-align:left"><div>${this.t(ru, en)}${dru ? `<small>${this.t(dru, den)}</small>` : ''}</div><span class="sw ${save.set[k] ? 'on' : ''}"></span></button>`;
    const flip = (k: 'snd' | 'mus' | 'vib' | 'inv') => () => { save.set[k] = !save.set[k]; persist(); this.applySettings(); this.settings(back); };
    this.show(this.header(this.t('Настройки', 'Settings')) + `<div class="scroll">
      ${row('snd', 'Звуки', 'Sounds')}${row('mus', 'Музыка', 'Music')}${row('vib', 'Вибрация', 'Haptics')}
      ${row('inv', 'Прямое управление', 'Direct aiming', 'Куда тянешь, туда и летишь. Выключено — как рогатка', 'Fly where you drag. Off: pull back like a slingshot')}
      <button class="item" data-a="lang" style="text-align:left"><div>${this.t('Язык', 'Language')}</div><span>${this.t('Русский', 'English')}</span></button></div>`, 'solid', {
      back, snd: flip('snd'), mus: flip('mus'), vib: flip('vib'), inv: flip('inv'),
      lang: () => { save.set.lang = this.lang === 'ru' ? 'en' : 'ru'; persist(); this.applySettings(); this.settings(back); },
    }, back);
  }

  /* ───────────── in game ───────────── */

  level(i: number) {
    this.g.playLevel(i); guardClose(true);
    this.hudScreen();
    this.toasts.textContent = '';
    this.toast(`${i + 1}. ${this.t(LEVELS[i].ru, LEVELS[i].en)}`);
  }
  private climbMenu() {
    const back = () => this.menu(false), best = save.daily[0] === today() ? save.daily[1] : 0;
    this.show(`<div class="panel"><h2>${this.t('Подъём', 'Climb')}</h2><p>${this.t('Снизу поднимается липкая жижа. В полёте можно оттолкнуться ещё раз.', 'Sticky goo is rising. You can launch once more in mid-air.')}</p>
      <button class="btn blue" data-a="run">${I.up}<span>${this.t('Новый забег', 'New run')}<small>${this.t('рекорд', 'best')} ${save.climb} ${this.t('м', 'm')}</small></span></button>
      <button class="btn" data-a="day">${I.cup}<span>${this.t('Трасса дня', 'Daily route')}<small>${this.t('одна на всех, сегодня', 'same for everyone, today')} ${best} ${this.t('м', 'm')}</small></span></button>
      <button class="btn teal" data-a="back">${this.t('Назад', 'Back')}</button></div>`, 'shade center', { run: () => this.climb(false), day: () => this.climb(true), back }, back);
  }
  private climb(daily: boolean) { this.daily = daily; this.g.playClimb(daily, today()); guardClose(true); this.hudScreen(); }
  private free() { this.g.playFree(); guardClose(true); this.hudScreen(); if (!save.free.cr.length) this.toast(this.t('Ищи кристаллы по стрелке', 'Follow the arrow to crystals'), CRYSTAL); }

  private hudScreen() {
    const m = this.g.mode, teach = m === 'level' && this.g.level === 0 && !save.lv[0];
    this.show(`<div class="hud"><button class="btn teal ico" data-a="pause" aria-label="${this.t('Пауза', 'Pause')}">${I.pause}</button>${m === 'level' ? `<button class="btn teal ico" data-a="again" aria-label="${this.t('Заново', 'Restart')}">${I.again}</button>` : ''}<span class="grow"></span><span class="chip" id="h1"></span><span class="chip" id="h2"></span></div>
      ${m === 'climb' ? `<div class="metres" style="top:calc(var(--top) + 66px)"><span id="hm">0</span><small>${this.daily ? this.t('трасса дня', 'daily route') : ''}</small></div>` : ''}
      ${teach ? `<div class="teach" id="teach"><i class="hand"></i>${this.t('Потяни назад и отпусти', 'Pull back and let go')}</div>` : ''}
      <button class="btn teal skip" id="skip" data-a="skip" hidden style="display:none">${this.t('Пропустить уровень', 'Skip level')}</button>`, 'clear hudscreen', {
      pause: () => this.pause(), again: () => this.g.restart(),
      skip: () => { const i = this.g.level; if (!save.lv[i]) { save.lv[i] = [0, 0, 0]; persist(); } this.level(i + 1); },
    }, () => this.pause());
    this.screen.style.pointerEvents = '';
    this.hud();
  }
  private last = ['', ''];
  private hud() {
    const g = this.g, s = g.sim, h1 = document.getElementById('h1'), h2 = document.getElementById('h2');
    if (!h1 || !h2) return;
    const a = g.mode === 'level' ? `${GEM}${s.gems}/3` : `${GEM}${s.gems}`;
    const b = g.mode === 'level' ? `${I.up}${s.launches}/${parOf(g.level)}` : g.mode === 'free' ? `${CRYSTAL}${save.free.cr.length}` : '';
    if (this.last[0] !== a || !h1.innerHTML) { h1.innerHTML = a; if (s.gems) { h1.classList.remove('bump'); void h1.offsetWidth; h1.classList.add('bump'); } }
    if (this.last[1] !== b || !h2.innerHTML) h2.innerHTML = b;
    h2.style.display = b ? '' : 'none';
    this.last = [a, b];
    const m = document.getElementById('hm');
    if (m) m.textContent = String(g.metres);
    if (s.launches > 0) { const t = document.getElementById('teach'); if (t) t.style.opacity = '0'; }
    const skip = document.getElementById('skip')!;
    if (g.mode === 'level' && g.deaths >= 10 && !save.lv[g.level] && g.level < LEVELS.length - 1) { skip.hidden = false; skip.style.display = ''; }
  }

  private pause() {
    if (this.g.sim.won) return;
    this.g.paused = true;
    const m = this.g.mode;
    this.show(`<div class="panel"><h2>${this.t('Пауза', 'Paused')}</h2><button class="btn blue" data-a="go">${I.play}${this.t('Дальше', 'Resume')}</button>
      ${m === 'level' ? `<button class="btn" data-a="again">${I.again}${this.t('Заново', 'Restart')}</button><button class="btn teal" data-a="levels">${this.t('Уровни', 'Levels')}</button>` : ''}
      ${m === 'free' ? `<button class="btn" data-a="origin">${I.home}${this.t('На стартовый остров', 'Back to the first island')}</button>` : ''}
      <button class="btn teal" data-a="set">${I.gear}${this.t('Настройки', 'Settings')}</button><button class="btn teal" data-a="home">${I.home}${this.t('В меню', 'Main menu')}</button></div>`, 'shade center', {
      go: () => this.resume(), again: () => { this.resume(); this.g.restart(); }, levels: () => { this.leave(); this.levels(); },
      origin: () => { save.free.x = save.free.y = 0; persist(); this.free(); }, set: () => this.settings(() => this.pause()), home: () => { this.leave(); this.menu(); },
    }, () => this.resume());
  }
  private resume() { this.g.paused = false; this.hudScreen(); }
  private leave() { persist(); this.achievements(); }

  private win(gems: number, launches: number, ms: number) {
    const i = this.g.level, par = parOf(i), mask = 1 | (gems >= 3 ? 2 : 0) | (launches <= par ? 4 : 0);
    const { reward, record } = finishLevel(i, mask, launches, Math.round(ms)), last = i === LEVELS.length - 1;
    const st = (on: number, label: string, k: number) => `<div class="${on ? 'yes' : 'no'}"><img src="./assets/star.webp" alt="" style="animation-delay:${0.25 + k * 0.2}s">${label}</div>`;
    this.show(`<div class="panel split"><h2>${last ? this.t('Ты держался до конца!', 'You stuck with it!') : this.t('Прилип!', 'Stuck it!')}</h2>
      <div class="stars">${st(1, this.t('финиш', 'finish'), 0)}${st(mask & 2, `${this.t('капли', 'drops')} ${gems}/3`, 1)}${st(mask & 4, `${this.t('прыжки', 'launches')} ${launches}/${par}`, 2)}</div>
      <div class="facts"><span class="chip">${GEM}+${reward}</span><span class="chip">&nbsp;${(ms / 1000).toFixed(1)} ${this.t('с', 's')}${record ? ` <b class="new">${this.t('рекорд', 'best')}</b>` : ''}</span></div>
      ${last ? '' : `<button class="btn blue big" data-a="next">${this.t('Дальше', 'Next')}${I.next}</button>`}
      <div class="pair"><button class="btn" data-a="again">${I.again}${this.t('Ещё раз', 'Again')}</button><button class="btn teal" data-a="levels">${this.t('Уровни', 'Levels')}</button></div>
      <button class="btn teal" data-a="share">${I.send}${this.t('Похвастаться', 'Share')}</button></div>`, 'shade center', {
      next: () => this.level(i + 1), again: () => this.level(i), levels: () => this.levels(),
      share: () => share(this.t(`Прошёл уровень «${LEVELS[i].ru}» в Stick With It, прыжков: ${launches}. Сможешь лучше?`, `I beat “${LEVELS[i].en}” in ${launches} launches in Stick With It. Can you do better?`)),
    }, () => this.levels());
    [1, mask & 2, mask & 4].forEach((on, k) => { if (on) setTimeout(() => { sound.play('star', k); haptic('light'); }, 330 + k * 200); });
    this.achievements();
  }

  private climbEnd(m: number, gems: number) {
    const best = m > save.climb, reward = gems + Math.floor(m / 10);
    save.climb = Math.max(save.climb, m); save.drops += reward;
    if (this.daily) save.daily = save.daily[0] === today() ? [today(), Math.max(save.daily[1], m)] : [today(), m];
    persist();
    this.show(`<div class="panel split"><h2>${best ? `<span class="new">${this.t('Новый рекорд!', 'New best!')}</span>` : this.t('Чвак.', 'Splat.')}</h2><div class="huge">${m} ${this.t('м', 'm')}</div>
      <div class="facts"><span class="chip">${GEM}+${reward}</span><span class="chip">&nbsp;${this.t('рекорд', 'best')} ${save.climb} ${this.t('м', 'm')}</span></div>
      <button class="btn blue big" data-a="again">${I.again}${this.t('Ещё раз', 'Again')}</button>
      <div class="pair"><button class="btn" data-a="share">${I.send}${this.t('Вызов другу', 'Challenge')}</button><button class="btn teal" data-a="home">${I.home}${this.t('В меню', 'Menu')}</button></div></div>`, 'shade center', {
      again: () => this.climb(this.daily), home: () => this.menu(),
      share: () => share(this.daily ? this.t(`Трасса дня в Stick With It: ${m} м. Она у всех одинаковая. Обгонишь?`, `Daily route in Stick With It: ${m} m. Same route for everyone. Beat me?`) : this.t(`Поднялся на ${m} м в Stick With It. Обгонишь?`, `I climbed ${m} m in Stick With It. Beat me?`)),
    }, () => this.menu());
    if (best) { sound.play('win'); haptic('success'); }
    this.achievements();
  }
}
