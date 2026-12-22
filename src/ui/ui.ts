/** All menus and the HUD. Plain DOM on top of the canvas; every string here is static or numeric. */
import { sound } from '../audio/audio.ts';
import { art } from '../core/pack.ts';
import { INK_COST } from '../game/game.ts';
import type { Game } from '../game/game.ts';
import { closeRun, loadBoard, openRun } from '../net/board.ts';
import { Link } from '../net/link.ts';
import { PROTOCOL } from '../net/protocol.ts';
import type { BoardKind, BoardRow, Friend, Player, ServerMsg } from '../net/protocol.ts';
import { LEVELS, PER_WORLD, WORLDS } from '../game/levels.ts';
import { ACHS, checkAchievements, finishLevel, parOf, persist, progress, save, starsOf, today, totalStars, unlocked, wipe } from '../game/store.ts';
import { postStory } from '../platform/story.ts';
import type { Card } from '../platform/story.ts';
import { appLink, askToWrite, canStory, closeApp, forgetMe, guardClose, openPage, haptic, inTelegram, initData, reportVisit, setBack, setHaptics, share, userLang } from '../platform/telegram.ts';
import { BIOMES } from '../render/atlas.ts';
import { HATS, SKINS } from '../render/blob.ts';
import { CallCard } from './call.ts';
import { act, face } from './face.ts';
import { EMOTES, KINDS, Party } from './party.ts';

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
  swords: '<svg viewBox="0 0 24 24"><path d="M4.500 4.500l10.500 10.500M19.500 4.500L9 15M4.500 4.500h3M4.500 4.500v3M19.500 4.500h-3M19.500 4.500v3M12.500 17.500l5-5M11.500 17.500l-5-5M16 16l3.500 3.500M8 16l-3.500 3.500"/></svg>',
  blot: '<svg viewBox="0 0 24 24"><path class="f" d="M12 3c1.600 0 1.500 2.600 3 3.100 1.600.500 3.200-1.300 4.300 0 1.100 1.400-1.200 2.700-.900 4.200.300 1.400 3.100 1.700 2.800 3.500-.300 1.700-2.900.900-3.900 2-1 1.200.400 3.700-1.200 4.500-1.500.700-2.500-1.700-4.100-1.700s-2.600 2.400-4.100 1.700c-1.600-.800-.200-3.300-1.200-4.500-1-1.100-3.600-.300-3.900-2-.300-1.800 2.500-2.100 2.800-3.500.300-1.500-2-2.800-.900-4.200 1.100-1.300 2.700.500 4.300 0 1.500-.500 1.400-3.100 3-3.100z"/></svg>',
  ram: '<svg viewBox="0 0 24 24"><path d="M4 12h8M8 7.500L12.500 12 8 16.500M16 5v14M20 8v8" stroke-width="3.200"/></svg>',
  story: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.500" stroke-dasharray="11 2.350"/><path d="M12 8.500v7M8.500 12h7"/></svg>',
  top: '<svg viewBox="0 0 24 24"><path d="M4 20v-6h5v6M9.500 20V5h5v15M15 20v-9h5v9"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="5.500" y="11" width="13" height="8.500" rx="2"/><path d="M8.500 11V8a3.500 3.500 0 0 1 7 0v3"/></svg>',
};
const pic = (n: string) => `<img src="${art(n)}" alt="">`;
/** Filled once the sprite pack is loaded. */
let GEM = '', STAR = '', CRYSTAL = '';
const WORLD_BG = ['#d98247', '#2f7560', '#4f9cc4', '#75486a', '#4f3c78'];
/** Player names are the only foreign text in the interface. */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

export class UI {
  private root = document.getElementById('ui')!;
  private toasts = document.createElement('div');
  private screen = document.createElement('div');
  private g: Game;
  private lang: 'ru' | 'en' = 'en';
  private actions = new Map<string, () => void>();
  private daily = false;
  private day = 0;
  private run: Promise<string> = Promise.resolve('');
  private link: Link;
  private friends: Friend[] | null = null;
  private room: { code: string; you: number; players: Player[]; live: boolean; round: number; over: boolean } | null = null;
  private score: [number, number] = [0, 0];
  private view: 'lobby' | 'wait' | 'play' | 'end' | '' = '';
  private count = 0;
  private party = new Party();
  private card = new CallCard(this.party);
  /** Challenges waiting for their turn: the first one is on screen, unless a fight is on. */
  private calls: { code: string; from: Player }[] = [];
  private backTo: (() => void) | null = null;
  /** Rematch: my wish, the rival's wish, and the heartbeat that goes with it. */
  private won = false; private foe = ''; private asked = false; private called = false; private heart = 0;
  /** Reaction combos of both players. */
  private combo = [{ n: 0, at: 0 }, { n: 0, at: 0 }];

  constructor(game: Game) {
    GEM = pic('gem'); STAR = pic('star'); CRYSTAL = pic('crystal');
    this.g = game;
    this.toasts.id = 'toasts';
    this.root.append(this.screen, this.card.box, this.party.frame, this.party.canvas, this.toasts);
    this.root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-a]');
      if (!b || (b as HTMLButtonElement).disabled) return;
      sound.unlock(); sound.play('tap'); haptic('select');
      (this.card.box.contains(b) ? this.card.actions : this.actions).get(b.dataset.a!)?.();
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.g.mode !== 'menu' && this.g.mode !== 'duel') { if (this.g.paused) this.resume(); else this.pause(); }
      if (e.key.toLowerCase() === 'r' && this.g.mode === 'level' && !this.g.paused && !this.g.sim.won) this.g.restart();
    });
    document.addEventListener('visibilitychange', () => {
      sound.suspend(document.hidden);
      this.link.send({ t: 'away', on: document.hidden });
      if (document.hidden) reportVisit(progress());
      if (document.hidden && this.g.mode !== 'menu' && this.g.mode !== 'duel' && !this.g.paused && !this.g.sim.won && !this.g.sim.dead) this.pause();
    });
    game.hooks = {
      net: () => {}, duelDead: () => {},
      hud: () => this.hud(),
      scene: () => this.scene(),
      win: (gems, launches, ms) => this.win(gems, launches, ms),
      climbEnd: (m, gems) => this.climbEnd(m, gems),
      toast: (ru, en) => this.toast(this.t(ru, en)),
      crystal: (n) => { this.toast(`${this.t('Кристалл', 'Crystal')} №${n}  +25`, CRYSTAL); this.achievements(); },
    };
    game.hooks.net = (m, now) => this.link.send(m, now);
    game.hooks.duelDead = (m, k) => this.link.send({ t: 'dead', m, k, round: this.room?.round ?? 0 }, true);
    this.link = new Link(() => ({ t: 'hi', v: PROTOCOL, init: initData(), guest: this.guest(), skin: save.skin, hat: save.hat, lang: this.lang, room: this.link.room || undefined }));
    this.link.onMessage = (m) => this.onNet(m);
    this.link.onStatus = () => { if (this.view === 'lobby') this.lobby(); };
    this.applySettings();
    // Always reachable while the game is open: friends see it, and their challenges land right here.
    if (inTelegram()) this.link.open();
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
    this.view = '';
    // Fire and flying emoji belong to the result screen only.
    this.party.stop(); clearInterval(this.heart);
    this.backTo = back;
    if (this.card.open) this.card.light(); else setBack(back);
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
      <div class="bar">${this.wallet()}<span class="chip">${STAR}${totalStars()}</span><span class="grow"></span>${gift ? `<button class="gift" data-a="gift" aria-label="${this.t('Подарок дня', 'Daily gift')}"><img src="${art('chest')}" alt=""></button>` : ''}</div>
      <h1 class="logo">${logo}</h1><div class="grow"></div>
      <div class="menu">
        <button class="btn blue big wide pop" data-a="play">${I.play}<span>${this.t('Играть', 'Play')}<small>${next + 1}. ${this.t(LEVELS[next].ru, LEVELS[next].en)}</small></span></button>
        <button class="btn pink wide pop" style="animation-delay:.04s" data-a="duel">${I.swords}<span>${this.t('Дуэль с другом', 'Duel a friend')}</span></button>
        <div class="pair">
          <button class="btn pop" style="animation-delay:.06s" data-a="climb">${I.up}<span>${this.t('Подъём', 'Climb')}<small>${save.climb ? save.climb + this.t(' м', ' m') : this.t('бесконечный', 'endless')}</small></span></button>
          <button class="btn pop" style="animation-delay:.12s" data-a="free">${I.globe}<span>${this.t('Свободный<br>мир', 'Free world')}</span></button>
        </div>
        <div class="row">
          <button class="btn teal ico pop" style="animation-delay:.18s" data-a="levels" aria-label="${this.t('Уровни', 'Levels')}"><img src="${art('star')}" alt="" height="26"></button>
          <button class="btn teal ico pop" style="animation-delay:.22s" data-a="shop" aria-label="${this.t('Гардероб', 'Wardrobe')}">${I.shop}</button>
          <button class="btn teal ico pop" style="animation-delay:.24s" data-a="top" aria-label="${this.t('Таблица лидеров', 'Leaderboard')}">${I.top}</button>
          <button class="btn teal ico pop" style="animation-delay:.26s" data-a="ach" aria-label="${this.t('Достижения', 'Achievements')}">${I.cup}</button>
          <button class="btn teal ico pop" style="animation-delay:.3s" data-a="set" aria-label="${this.t('Настройки', 'Settings')}">${I.gear}</button>
        </div>
      </div>`, 'clear', {
      duel: () => this.duel(), play: () => this.level(next), climb: () => this.climbMenu(), free: () => this.free(), levels: () => this.levels(),
      top: () => this.board('day'), shop: () => this.shop('skin'), ach: () => this.ach(), set: () => this.settings(() => this.menu(false)), gift: () => this.gift(),
    }, null);
  }
  private nextLevel() { let i = 0; while (i < LEVELS.length - 1 && save.lv[i]) i++; return i; }

  private gift() {
    const d = today(), streak = save.gift[0] === d - 1 ? Math.min(save.gift[1] + 1, 7) : 1, prize = 10 + streak * 10;
    save.gift = [d, streak]; save.drops += prize; persist();
    sound.play('crystal'); haptic('success');
    this.show(`<div class="panel"><h2>${this.t('Подарок дня', 'Daily gift')}</h2><img src="${art('chest')}" alt="" style="width:150px;margin:auto" class="gift"><div class="huge">+${prize}</div>
      <p>${this.t(`День ${streak} из 7. Завтра будет больше!`, `Day ${streak} of 7. More tomorrow!`)}</p><button class="btn blue" data-a="ok">${this.t('Забрать', 'Collect')}</button></div>`, 'shade center', { ok: () => this.menu(false) }, () => this.menu(false));
  }

  levels() {
    const stars = (i: number) => `<span class="st">${[0, 1, 2].map((k) => `<img src="${art('star')}" alt="" class="${k < starsOf(i) ? '' : 'no'}">`).join('')}</span>`;
    const now = this.nextLevel(), acts: Record<string, () => void> = { back: () => this.menu(this.g.mode !== 'menu') };
    LEVELS.forEach((_, i) => { acts['l' + i] = () => this.level(i); });
    this.show(this.header(this.t('Уровни', 'Levels')) + `<div class="scroll">${WORLDS.map((w, k) => {
      const ids = Array.from({ length: PER_WORLD }, (_, j) => k * PER_WORLD + j);
      return `<section class="world" style="--w:${WORLD_BG[k]};--e:url(${art(`edge_${BIOMES[k]}`)})"><header><div><h3>${this.t(w.ru, w.en)}</h3><p>${this.t(w.subRu, w.subEn)}</p></div><span class="sum">${STAR}${ids.reduce((s, i) => s + starsOf(i), 0)}/18</span></header>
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
      <button class="item" data-a="lang" style="text-align:left"><div>${this.t('Язык', 'Language')}</div><span>${this.t('Русский', 'English')}</span></button>
      <div class="legal"><button data-a="privacy">${this.t('Конфиденциальность', 'Privacy')}</button><button data-a="terms">${this.t('Условия', 'Terms')}</button><button data-a="erase">${this.t('Удалить мои данные', 'Delete my data')}</button></div></div>`, 'solid', {
      privacy: () => openPage(`privacy.html#${this.lang}`), terms: () => openPage(`terms.html#${this.lang}`), erase: () => this.erase(back),
      back, snd: flip('snd'), mus: flip('mus'), vib: flip('vib'), inv: flip('inv'),
      lang: () => { save.set.lang = this.lang === 'ru' ? 'en' : 'ru'; persist(); this.applySettings(); this.settings(back); },
    }, back);
  }

  /** Deletion in two steps: it cannot be undone. */
  private erase(back: () => void, failed = false) {
    const cancel = () => this.settings(back);
    this.show(`<div class="panel"><h2>${this.t('Удалить всё?', 'Delete everything?')}</h2><p>${this.t('Исчезнут уровни, капли, шапки, рекорды и друзья. Вернуть их будет нельзя.', 'Levels, drops, hats, records and friends will disappear for good.')}</p>
      ${failed ? `<p class="bad">${this.t('Сервер не ответил, ничего не удалено. Попробуй ещё раз.', 'The server did not answer and nothing was deleted. Try again.')}</p>` : ''}
      <button class="btn blue" data-a="back">${this.t('Оставить', 'Keep')}</button><button class="btn teal" data-a="yes">${this.t('Удалить навсегда', 'Delete forever')}</button></div>`, 'shade center', {
      back: cancel, yes: async () => {
        this.screen.querySelectorAll<HTMLButtonElement>('.btn').forEach((b) => { b.disabled = true; });
        this.link.close();
        if (!await forgetMe()) { if (inTelegram()) this.link.open(); this.erase(back, true); return; }
        wipe();
        this.g.paused = true;
        this.show(`<div class="panel"><h2>${this.t('Готово', 'Done')}</h2><p>${this.t('Все данные удалены.', 'All your data has been deleted.')}</p><button class="btn blue" data-a="bye">${this.t('Закрыть игру', 'Close the game')}</button></div>`, 'solid center', { bye: closeApp }, closeApp);
      },
    }, cancel);
  }

  /* ───────────── in game ───────────── */

  /** `opening` plays the flight over the map; a retry goes straight to business. */
  level(i: number, opening = true) {
    this.g.playLevel(i, opening); guardClose(true);
    this.hudScreen();
    this.toasts.textContent = '';
    if (!this.g.intro) this.toast(`${i + 1}. ${this.t(LEVELS[i].ru, LEVELS[i].en)}`);
  }
  private climbMenu() {
    const back = () => this.menu(false), best = save.daily[0] === today() ? save.daily[1] : 0;
    this.show(`<div class="panel"><h2>${this.t('Подъём', 'Climb')}</h2><p>${this.t('Снизу поднимается липкая жижа. В полёте можно оттолкнуться ещё раз.', 'Sticky goo is rising. You can launch once more in mid-air.')}</p>
      <button class="btn blue" data-a="run">${I.up}<span>${this.t('Новый забег', 'New run')}<small>${this.t('рекорд', 'best')} ${save.climb} ${this.t('м', 'm')}</small></span></button>
      <button class="btn" data-a="day">${I.cup}<span>${this.t('Трасса дня', 'Daily route')}<small>${this.t('одна на всех, сегодня', 'same for everyone, today')} ${best} ${this.t('м', 'm')}</small></span></button>
      <button class="btn teal" data-a="top">${I.top}${this.t('Таблица лидеров', 'Leaderboard')}</button>
      <button class="btn teal" data-a="back">${this.t('Назад', 'Back')}</button></div>`, 'shade center', { top: () => this.board('day'), run: () => this.climb(false), day: () => this.climb(true), back }, back);
  }
  private climb(daily: boolean) { this.daily = daily; this.day = today(); this.run = openRun(daily ? this.day : 0); this.g.playClimb(daily, this.day); guardClose(true); this.hudScreen(); }
  /* ───────────── leaderboard ───────────── */

  private board(kind: BoardKind, friends = false) {
    const back = () => this.menu(this.g.mode !== 'menu'), unit = kind === 'duel' ? '' : this.t(' м', ' m');
    const tab = (k: BoardKind, ru: string, en: string) => `<button class="${k === kind ? 'on' : ''}" data-a="${k}">${this.t(ru, en)}</button>`;
    this.show(this.header(this.t('Лидеры', 'Leaders')) + `<div class="tabs">${tab('day', 'Сегодня', 'Today')}${tab('climb', 'Рекорд', 'Best')}${tab('duel', 'Дуэли', 'Duels')}</div>
      <div class="scroll ranks" id="ranks"><p class="note">${this.t('Загрузка…', 'Loading…')}</p></div>
      <div class="foot"><div class="tabs"><button class="${friends ? '' : 'on'}" data-a="all">${this.t('Все', 'Everyone')}</button><button class="${friends ? 'on' : ''}" data-a="friends">${this.t('Друзья', 'Friends')}</button></div>
      <button class="btn blue wide" data-a="play">${kind === 'duel' ? `${I.swords}${this.t('В дуэль', 'Duel')}` : `${I.up}${this.t('Побить', 'Beat it')}`}</button></div>`, 'solid', {
      back, day: () => this.board('day', friends), climb: () => this.board('climb', friends), duel: () => this.board('duel', friends),
      all: () => this.board(kind), friends: () => this.board(kind, true), play: () => (kind === 'duel' ? this.duel() : this.climb(kind === 'day')),
    }, back);
    const box = document.getElementById('ranks')!;
    const row = (r: BoardRow) => `<div class="item rank ${r.me ? 'me' : ''} ${r.n < 4 ? 'p' + r.n : ''}"><b>${r.n}</b><div>${esc(r.name)}${r.me ? ` <i>${this.t('это ты', 'you')}</i>` : r.fr ? ` <i>${this.t('друг', 'friend')}</i>` : ''}</div><span>${r.v}${unit}</span></div>`;
    void loadBoard(kind, today(), friends).then((v) => {
      // The player may have switched tabs while the answer was on its way.
      if (!box.isConnected) return;
      if (!v) { box.innerHTML = `<p class="note">${this.t('Нет связи с сервером', 'No connection')}</p>`; return; }
      const empty = !inTelegram() && friends ? this.t('Друзья видны в Telegram', 'Friends are shown in Telegram') : kind === 'day' ? this.t('Сегодня ещё никто не бежал. Будь первым!', 'Nobody has run today. Be the first!') : this.t('Пока пусто. Будь первым!', 'Empty so far. Be the first!');
      box.innerHTML = v.top.length ? v.top.map(row).join('') + (v.me && v.me.n > v.top.length ? `<p class="note">···</p>${row(v.me)}` : '') : `<p class="note">${empty}</p>`;
    });
  }
  /** Sends a finished climb and shows the new place on the result panel. */
  private rankRun(m: number) {
    const chip = document.getElementById('rank')!, day = this.daily ? this.day : 0;
    void closeRun(this.run, m, day).then((v) => {
      if (!v?.me || !chip.isConnected) return;
      chip.innerHTML = `${I.top}${v.me.n} ${this.t('место', 'place')}${day ? this.t(' сегодня', ' today') : ''}`;
      chip.hidden = false;
      if (v.me.n <= 3 && v.total > 3) { sound.play('star', 1); haptic('success'); }
    });
  }

  private free() { this.g.playFree(); guardClose(true); this.hudScreen(); if (!save.free.cr.length) this.toast(this.t('Ищи кристаллы по стрелке', 'Follow the arrow to crystals'), CRYSTAL); }

  /* ───────────── duel ───────────── */

  private guest() {
    try {
      let g = localStorage.getItem('stick-guest');
      if (!g) { g = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('stick-guest', g); }
      return g;
    } catch { return ''; }
  }

  /** Entry point: the lobby, or straight into a friend's room. */
  duel(room = '') {
    this.link.room = room;
    this.link.open();
    if (room && this.g.mode !== 'menu') this.g.playMenu();
    this.link.send({ t: 'look', skin: save.skin, hat: save.hat });
    if (room && this.link.online) this.link.send({ t: 'join', code: room });
    if (room) this.waiting(this.t('Заходим в комнату…', 'Entering the room…'), ''); else this.lobby();
  }
  private quitDuel() { this.link.send({ t: 'leave' }); this.link.room = ''; this.room = null; clearInterval(this.count); }

  private lobby() {
    const back = () => { this.quitDuel(); if (!inTelegram()) { this.link.close(); this.friends = null; } this.menu(this.g.mode !== 'menu'); }, on = this.link.online, acts: Record<string, () => void> = { back, invite: () => this.link.send({ t: 'create' }) };
    if (this.g.mode !== 'menu') this.g.playMenu();
    guardClose(false);
    const rows = (this.friends ?? []).map((f, i) => {
      acts['f' + i] = () => { this.waiting(`${this.t('Зовём', 'Calling')} ${f.name}…`, ''); this.link.send({ t: 'invite', id: f.id }); };
      acts['x' + i] = () => this.link.send({ t: 'unfriend', id: f.id });
      return `<div class="item"><i class="dot ${f.on ? 'on' : ''}"></i><div>${esc(f.name)}<small>${this.t('победы', 'wins')} ${f.w} : ${f.l}</small></div><button class="btn pink small" data-a="f${i}">${I.swords}${this.t('В бой', 'Fight')}</button><button class="x" data-a="x${i}" aria-label="${this.t('Удалить из друзей', 'Remove friend')}">×</button></div>`;
    }).join('');
    this.show(this.header(this.t('Дуэль', 'Duel')) + `<div class="scroll">
      <div class="how"><p>${I.up}${this.t('Продержись дольше', 'Outlast them')}</p><p>${I.ram}${this.t('Сбивай', 'Ram')}</p><p>${I.blot}${this.t(`${INK_COST} капли = клякса`, `${INK_COST} drops = ink`)}</p></div>
      <button class="btn blue big wide" data-a="invite" ${on ? '' : 'disabled'}>${I.send}${on ? this.t('Позвать друга', 'Invite a friend') : this.t('Подключаемся…', 'Connecting…')}</button>
      ${rows ? `<h3>${this.t('Друзья', 'Friends')}</h3>${rows}` : `<p class="note">${inTelegram() ? this.t('Друзья появятся здесь', 'Friends will appear here') : this.t('Друзья сохраняются в Telegram', 'Friends are kept in Telegram')}</p>`}</div>`, 'solid', acts, back);
    this.view = 'lobby';
    this.nextCall();
  }

  private storyButton() { return canStory() ? `<button class="btn pink" data-a="story">${I.story}${this.t('В сторис', 'To story')}</button>` : ''; }
  private story(card: Card) {
    const b = this.screen.querySelector<HTMLButtonElement>('[data-a=story]');
    if (b) b.disabled = true;
    postStory(card)
      .catch((e: unknown) => { console.error(e); this.toast(this.t('Не вышло, попробуй ещё раз', 'That failed, try again')); })
      .finally(() => { if (b) b.disabled = false; });
  }

  /** Puts the next challenge on screen, over whatever the player is doing. */
  private nextCall() {
    const c = this.calls[0];
    if (!c || this.card.open || this.room?.live) return;
    const g = this.g, running = g.mode !== 'menu' && g.mode !== 'duel', was = g.paused, f = this.friends?.find((q) => q.id === c.from.id);
    if (running) g.paused = true;
    const done = () => { this.calls = this.calls.filter((q) => q !== c); this.hangUp(); };
    // Back from a call into a flying blob would be cruel: land on the pause screen instead.
    this.unpause = () => { if (!running || was) return; if (g.sim.dead || g.sim.won) g.paused = false; else this.pause(); };
    this.card.show({
      code: c.code, name: c.from.name, ru: this.lang === 'ru', score: f && f.w + f.l ? [f.w, f.l] : null,
      face: face(SKINS.find((q) => q.id === c.from.skin) ?? SKINS[0], c.from.hat && HATS.some((h) => h.id === c.from.hat) ? g.gl.atlas.icon('hat_' + c.from.hat) : '', 'happy'),
      note: g.mode === 'climb' && !g.sim.dead && g.metres > 0 ? this.t(`Забег засчитаем: ${g.metres} м`, `Your run will count: ${g.metres} m`) : '',
      accept: () => {
        // The interrupted climb is not wasted.
        if (g.mode === 'climb' && !g.sim.dead && g.metres > 0) { this.bankClimb(g.metres, g.sim.gems); void closeRun(this.run, g.metres, this.daily ? this.day : 0); }
        this.unpause = () => {};
        done();
        g.paused = false;
        if (this.room) this.quitDuel();
        this.duel(c.code);
      },
      decline: (late) => { this.link.send({ t: 'decline', code: c.code, late }, true); done(); this.nextCall(); },
    });
    setBack(() => this.card.actions.get('no')?.());
  }
  private unpause: () => void = () => {};
  private hangUp() {
    this.card.hide();
    setBack(this.backTo);
    const resume = this.unpause;
    this.unpause = () => {};
    resume();
    // The rematch fire under the card was put out with it.
    if (this.view === 'end' && this.called) this.ignite();
  }

  private invite(code: string) {
    const url = inTelegram() ? appLink(`d_${code}`) : `${location.origin}${location.pathname}?room=${code}`;
    share(this.t('⚔️ Вызываю тебя на дуэль в Stick With It! Жми, я уже жду.', '⚔️ I challenge you to a duel in Stick With It! Tap, I am waiting.'), url);
  }
  private waiting(text: string, code: string) {
    const back = () => { this.quitDuel(); this.lobby(); };
    this.show(`<div class="panel"><h2></h2><div class="spin">${I.swords}</div>${code ? `<p>${this.t('Не закрывай игру', 'Keep the game open')}</p><button class="btn blue" data-a="send">${I.send}${this.t('Отправить ссылку', 'Send the link')}</button>` : ''}<button class="btn teal" data-a="back">${this.t('Отмена', 'Cancel')}</button></div>`, 'shade center', { back, send: () => this.invite(code) }, back);
    this.screen.querySelector('h2')!.textContent = text;
    this.view = 'wait';
  }

  private onNet(m: ServerMsg) {
    const r = this.room;
    switch (m.t) {
      case 'me': case 'friends': this.friends = m.friends; if (this.view === 'lobby') this.lobby(); break;
      case 'room': {
        const first = !r || r.code !== m.code;
        this.link.room = m.code;
        this.room = { ...(first ? { live: false, round: 0, over: false } : r), code: m.code, you: m.you, players: m.players };
        if (first && m.players.length < 2) this.waiting(this.t('Ждём соперника', 'Waiting for a rival'), m.code);
        break;
      }
      case 'invited': if (m.live) sound.play('call'); this.toast(m.busy ? this.t('Друг сейчас в бою, увидит вызов после него', 'Your friend is in a fight and will see it afterwards') : m.live ? this.t('⚡ Вызов уже у друга на экране!', '⚡ The challenge is on their screen!') : m.ok ? this.t('Приглашение отправлено', 'Invitation sent') : this.t('Бот не смог написать другу, отправь ссылку сам', 'The bot could not reach your friend, send the link yourself')); break;
      case 'call':
        if (this.calls.some((c) => c.code === m.code)) break;
        this.calls.push({ code: m.code, from: m.from });
        if (this.room?.live) { this.toast(`⚔️ ${esc(m.from.name)}: ${this.t('вызов после боя', 'challenge after the fight')}`); haptic('light'); }
        this.nextCall();
        break;
      case 'uncall':
        this.calls = this.calls.filter((c) => c.code !== m.code);
        if (this.card.open === m.code) { this.hangUp(); this.toast(this.t('Вызов отменён', 'The challenge was withdrawn')); }
        break;
      case 'declined':
        if (m.late) { this.toast(this.t('Пока не отвечает. Приглашение в Telegram ещё работает', 'No answer yet. The Telegram invitation still works')); break; }
        this.quitDuel(); this.lobby(); this.toast(this.t('Сейчас не может. Позови позже!', 'Not now. Try again later!')); sound.play('deny');
        break;
      case 'go': if (r) { this.asked = this.called = false; r.live = true; r.over = false; r.round = m.round; this.score = m.score; this.round(m.seed, m.ms); } break;
      case 'end': if (r) { r.live = false; r.over = m.over; this.score = m.score; this.roundEnd(m); } break;
      case 'again': this.called = true; this.ignite(); break;
      case 'emo': this.react(m.e, 1); break;
      case 'left':
        this.link.room = ''; this.room = null; clearInterval(this.count);
        this.toast(this.t('Соперник вышел', 'Your rival has left'));
        if (this.view === 'end') { this.called = false; this.party.blaze(false); clearInterval(this.heart); this.screen.querySelector('.panel')?.classList.remove('called'); this.screen.querySelector('[data-a=again]')?.remove(); this.title(); } else this.lobby();
        break;
      case 'err':
        // Outside the duel screens a refused connection is nobody's business.
        if (m.e === 'auth') this.link.close();
        if (m.e === 'auth' && !this.room && this.view !== 'lobby' && this.view !== 'wait') break;
        this.link.room = '';
        this.toast({ full: this.t('В комнате уже двое', 'The room is full'), gone: this.t('Эта комната уже закрыта', 'This room is closed'), auth: this.t('Открой игру заново из бота', 'Reopen the game from the bot'), wait: this.t('Подожди немного перед новым вызовом', 'Wait a little before calling again') }[m.e]);
        this.room = null; this.lobby();
        break;
      default: this.g.receive(m);
    }
  }

  private round(seed: number, ms: number) {
    const r = this.room!, rival = r.players[1 - r.you];
    this.g.playDuel(seed, r.you, rival, ms, r.round); guardClose(true);
    this.toasts.textContent = '';
    const quit = () => this.surrender();
    this.show(`<div class="hud"><button class="btn teal ico" data-a="quit" aria-label="${this.t('Выйти', 'Leave')}">${I.home}</button><span class="grow"></span><div class="versus"><span><b id="n0"></b><i id="m0">0</i></span><em id="sc"></em><span><b id="n1"></b><i id="m1">0</i></span></div><span class="grow"></span><span class="ico"></span></div>
      <div class="count" id="count"></div><button class="btn pink ink" id="ink" data-a="ink" disabled>${I.blot}<span id="am"></span></button>`, 'clear', { quit, ink: () => this.g.throwInk() }, quit);
    this.view = 'play';
    document.getElementById('n0')!.textContent = this.t('Ты', 'You');
    document.getElementById('n1')!.textContent = rival.name;
    const end = performance.now() + ms, box = document.getElementById('count')!;
    let last = -1;
    clearInterval(this.count);
    const tick = () => {
      const left = Math.ceil((end - performance.now()) / 1000), n = Math.min(3, left);
      if (n === last) return;
      last = n;
      box.innerHTML = n > 0 ? `<b>${n}</b><small>${this.t('Потяни назад и отпусти', 'Pull back and let go')}</small>` : `<b>${this.t('Вверх!', 'Go!')}</b>`;
      sound.play(n > 0 ? 'tap' : 'win'); haptic(n > 0 ? 'light' : 'success');
      if (n <= 0) { clearInterval(this.count); setTimeout(() => { box.innerHTML = ''; }, 700); }
    };
    tick(); this.count = window.setInterval(tick, 60);
    this.duelHud();
  }
  private duelHud() {
    const g = this.g, set = (id: string, v: string) => { const e = document.getElementById(id); if (e && e.textContent !== v) e.textContent = v; }, u = this.room?.you ?? 0, unit = this.t(' м', ' m');
    set('m0', g.metres + unit); set('m1', (g.rival?.m ?? 0) + unit); set('sc', `${this.score[u]} : ${this.score[1 - u]}`); set('am', `${Math.min(g.ammo, INK_COST)}/${INK_COST}`);
    const b = document.getElementById('ink') as HTMLButtonElement | null;
    if (b) { b.disabled = g.ammo < INK_COST; b.classList.toggle('ready', !b.disabled); }
  }
  private surrender() {
    const back = () => { dlg.remove(); }, dlg = document.createElement('div');
    dlg.className = 'screen shade center dlg';
    dlg.innerHTML = `<div class="panel"><h2>${this.t('Сдаться?', 'Give up?')}</h2><button class="btn blue" data-a="stay">${this.t('Играть дальше', 'Keep playing')}</button><button class="btn teal" data-a="give">${this.t('Сдаться', 'Give up')}</button></div>`;
    this.actions.set('stay', back);
    this.actions.set('give', () => { this.quitDuel(); this.lobby(); });
    this.screen.querySelector('.dlg')?.remove();
    this.screen.append(dlg);
  }

  private roundEnd(m: Extract<ServerMsg, { t: 'end' }>) {
    const u = this.room!.you, win = m.winner === u, rival = this.room!.players[1 - u];
    clearInterval(this.count);
    this.g.endDuel(win);
    this.duelHud();
    sound.play(win ? 'win' : 'deny'); haptic(win ? 'success' : 'error');
    const line = `${m.m[u]} ${this.t('м', 'm')} : ${m.m[1 - u]} ${this.t('м', 'm')}`;
    if (!m.over) {
      const box = document.getElementById('count');
      this.screen.querySelector('.dlg')?.remove();
      if (box) box.innerHTML = `<b class="${win ? 'new' : 'bad'}">${win ? this.t('Раунд твой!', 'Round won!') : this.t('Раунд проигран', 'Round lost')}</b><small>${line}</small>`;
      return;
    }
    const prize = win ? 30 : 8;
    save.drops += prize;
    if (win) save.stat.duel = (save.stat.duel ?? 0) + 1;
    persist();
    setTimeout(() => {
      if (this.room && !this.room.over) return;
      const back = () => { this.quitDuel(); this.lobby(); }, acts: Record<string, () => void> = {
        back, again: () => {
          this.asked = true;
          this.link.send({ t: 'again' }, true);
          this.party.blaze(false); clearInterval(this.heart);
          const b = this.screen.querySelector<HTMLButtonElement>('[data-a=again]')!;
          b.disabled = true; b.classList.remove('lit'); b.classList.add('wait');
          b.textContent = this.called ? this.t('Погнали!', 'Here we go!') : this.t('Ждём ответа…', 'Waiting for an answer…');
          sound.play(this.called ? 'fire' : 'ignite'); haptic('heavy');
        },
        story: () => this.story({ top: this.t('Победа в дуэли', 'Duel won'), big: `${m.score[u]} : ${m.score[1 - u]}`, ask: this.t('Кто следующий?', 'Who is next?'), caption: this.t('Кто следующий? ⚔️', 'Who is next? ⚔️') }),
        share: () => share(win ? this.t(`Победил в дуэли ${m.score[u]}:${m.score[1 - u]} в Stick With It. Кто следующий?`, `Won a duel ${m.score[u]}:${m.score[1 - u]} in Stick With It. Who is next?`) : this.t('Меня только что размазали в Stick With It. Отомсти за меня!', 'I just got splattered in Stick With It. Avenge me!')),
      };
      EMOTES.forEach((_, i) => { acts['e' + i] = () => { this.link.send({ t: 'emo', e: i }, true); this.react(i, 0); }; });
      const his = this.g.rival?.skin ?? SKINS[2], hat = (id: string) => (HATS.some((h) => h.id === id && id) ? this.g.gl.atlas.icon('hat_' + id) : '');
      this.show(`<div class="panel split over"><h2 id="title"></h2>
        <div class="ring"><div class="who" id="f0">${face(this.g.skin(), hat(save.hat), win ? 'happy' : 'sad')}<small></small></div><div class="huge">${m.score[u]}:${m.score[1 - u]}</div><div class="who" id="f1">${face(his, hat(rival.hat), win ? 'sad' : 'happy')}<small></small></div></div>
        <div class="facts"><span class="chip">${GEM}+${prize}</span></div>
        <div class="emotes">${EMOTES.map((e, i) => `<button data-a="e${i}">${e}</button>`).join('')}</div>
        ${this.room ? `<button class="btn blue big rematch" data-a="again"><span>${I.again}<em>${this.t('Реванш', 'Rematch')}</em></span></button>` : ''}
        ${win ? this.storyButton() : ''}
        <div class="pair"><button class="btn" data-a="share">${I.send}${this.t('Похвастаться', 'Share')}</button><button class="btn teal" data-a="back">${this.t('Выйти', 'Leave')}</button></div></div>`, 'shade center', acts, back);
      document.querySelector('#f0 small')!.textContent = this.t('Ты', 'You');
      document.querySelector('#f1 small')!.textContent = rival.name;
      this.view = 'end'; this.won = win; this.foe = rival.name; this.asked = false;
      this.combo.forEach((c) => { c.n = 0; });
      this.title();
      // The rival may have been faster than this very screen.
      if (this.called) this.ignite();
      this.nextCall();
      this.achievements();
      setTimeout(askToWrite, 1500);
    }, 1300);
  }

  private title() {
    const h = document.getElementById('title');
    if (!h) return;
    h.className = this.won ? 'new' : '';
    h.textContent = this.won ? this.t('Победа!', 'Victory!') : this.t('Размазали', 'Splattered');
  }
  /** The rival wants more: the whole screen catches fire until the player answers. */
  private ignite() {
    const p = this.screen.querySelector('.panel'), b = this.screen.querySelector('[data-a=again]'), h = document.getElementById('title');
    if (this.view !== 'end' || this.asked || !p || !b || !h) return;
    p.classList.add('called'); b.classList.add('lit');
    b.querySelector('em')!.textContent = this.t('Принять вызов', 'Accept');
    h.className = 'flame';
    h.innerHTML = `<b>${this.t('Реванш!', 'Rematch!')}</b><small></small>`;
    h.querySelector('small')!.textContent = this.t(`${this.foe} бросает вызов`, `${this.foe} challenges you`);
    this.party.blaze(true, [() => document.getElementById('title'), () => this.screen.querySelector('.rematch.lit')]);
    sound.play('call'); haptic('heavy');
    let beats = 0;
    clearInterval(this.heart);
    this.heart = window.setInterval(() => {
      // The button keeps beating, the phone calms down after a while.
      if (++beats > 9) { clearInterval(this.heart); return; }
      sound.play('heart'); haptic('medium');
    }, 1100);
  }

  /** A reaction from me (0) or from the rival (1): both phones play the same scene. */
  private react(e: number, side: 0 | 1) {
    const kind = KINDS[e], c = this.combo[side], now = performance.now();
    if (!kind) return;
    c.n = now - c.at < 1600 ? c.n + 1 : 1; c.at = now;
    const box = document.getElementById('f' + side), r = box?.getBoundingClientRect(), power = Math.min(c.n, 8), panel = this.screen.querySelector('.panel');
    act(box, kind);
    const shake = (cls: string) => {
      if (cls === 'squash') { sound.play('clap', power); haptic('rigid'); }
      panel?.classList.remove('giggle', 'groove', 'quake', 'squash', 'hot');
      if (panel) { void (panel as HTMLElement).offsetWidth; panel.classList.add(cls); }
    };
    this.party.react(kind, r?.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: side ? innerWidth - 60 : 60, y: innerHeight * 0.4 }, c.n, this.lang === 'ru' ? ['ХА', 'ХА-ХА', 'АХАХ', 'ОЙ, НЕ МОГУ'] : ['HA', 'HA-HA', 'LOL', 'I CAN’T'], shake);
    if (kind !== 'clap') { sound.play(kind === 'fire' ? 'flame' : kind, power); haptic(kind === 'scream' ? 'heavy' : 'medium'); }
    if (c.n % 5 === 0) {
      const w = this.lang === 'ru' ? ['УГАР!', 'РАЗНОС!', 'ЛЕГЕНДА!', 'ОСТАНОВИСЬ!'] : ['WILD!', 'EPIC!', 'LEGEND!', 'STOP IT!'];
      this.party.mega(w[Math.min(w.length, c.n / 5) - 1]); sound.play('win'); haptic('success');
    }
  }

  private hudScreen() {
    const m = this.g.mode, teach = m === 'level' && this.g.level === 0 && !save.lv[0];
    this.show(`<div class="hud"><button class="btn teal ico" data-a="pause" aria-label="${this.t('Пауза', 'Pause')}">${I.pause}</button>${m === 'level' ? `<button class="btn teal ico" data-a="again" aria-label="${this.t('Заново', 'Restart')}">${I.again}</button>` : ''}<span class="grow"></span><span class="chip" id="h1"></span><span class="chip" id="h2"></span></div>
      ${m === 'climb' ? `<div class="metres" style="top:calc(var(--top) + 66px)"><span id="hm">0</span><small>${this.daily ? this.t('трасса дня', 'daily route') : ''}</small></div>` : ''}
      ${m === 'level' ? `<div class="opening"><small>${this.t('Уровень', 'Level')} ${this.g.level + 1}</small><b>${this.t(LEVELS[this.g.level].ru, LEVELS[this.g.level].en)}</b></div><p class="tapnote"></p>` : ''}
      ${teach ? `<div class="teach" id="teach"><i class="hand"></i>${this.t('Потяни назад и отпусти', 'Pull back and let go')}</div>` : ''}
      <button class="btn teal skip" id="skip" data-a="skip" hidden style="display:none">${this.t('Пропустить уровень', 'Skip level')}</button>`, 'clear hudscreen', {
      pause: () => this.pause(), again: () => { this.g.restart(); this.scene(); },
      skip: () => { const i = this.g.level; if (!save.lv[i]) { save.lv[i] = [0, 0, 0]; persist(); } this.level(i + 1); },
    }, () => this.pause());
    this.screen.style.pointerEvents = '';
    this.hud(); this.scene();
  }
  /** Hides the controls during the opening flight. */
  private scene() {
    const g = this.g, n = this.screen.querySelector('.tapnote');
    if (!n) return;
    this.screen.classList.toggle('cine', !!g.intro);
    n.textContent = g.intro ? this.t('Нажми, чтобы ускорить', 'Tap to speed up') : '';
  }
  private last = ['', ''];
  private hud() {
    if (this.g.mode === 'duel') { this.duelHud(); return; }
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
    reportVisit(progress());
    const st = (on: number, label: string, k: number) => `<div class="${on ? 'yes' : 'no'}"><img src="${art('star')}" alt="" style="animation-delay:${0.25 + k * 0.2}s">${label}</div>`;
    this.show(`<div class="panel split"><h2>${last ? this.t('Ты держался до конца!', 'You stuck with it!') : this.t('Прилип!', 'Stuck it!')}</h2>
      <div class="stars">${st(1, this.t('финиш', 'finish'), 0)}${st(mask & 2, `${this.t('капли', 'drops')} ${gems}/3`, 1)}${st(mask & 4, `${this.t('прыжки', 'launches')} ${launches}/${par}`, 2)}</div>
      <div class="facts"><span class="chip">${GEM}+${reward}</span><span class="chip">&nbsp;${(ms / 1000).toFixed(1)} ${this.t('с', 's')}${record ? ` <b class="new">${this.t('рекорд', 'best')}</b>` : ''}</span></div>
      ${last ? '' : `<button class="btn blue big" data-a="next">${this.t('Дальше', 'Next')}${I.next}</button>`}
      <div class="pair"><button class="btn" data-a="again">${I.again}${this.t('Ещё раз', 'Again')}</button><button class="btn teal" data-a="levels">${this.t('Уровни', 'Levels')}</button></div>
      <button class="btn teal" data-a="share">${I.send}${this.t('Похвастаться', 'Share')}</button></div>`, 'shade center', {
      next: () => this.level(i + 1), again: () => this.level(i, false), levels: () => this.levels(),
      share: () => share(this.t(`Прошёл уровень «${LEVELS[i].ru}» в Stick With It, прыжков: ${launches}. Сможешь лучше?`, `I beat “${LEVELS[i].en}” in ${launches} launches in Stick With It. Can you do better?`)),
    }, () => this.levels());
    [1, mask & 2, mask & 4].forEach((on, k) => { if (on) setTimeout(() => { sound.play('star', k); haptic('light'); }, 330 + k * 200); });
    this.achievements();
  }

  private bankClimb(m: number, gems: number) {
    const best = m > save.climb, reward = gems + Math.floor(m / 10);
    save.climb = Math.max(save.climb, m); save.drops += reward;
    if (this.daily) save.daily = save.daily[0] === this.day ? [this.day, Math.max(save.daily[1], m)] : [this.day, m];
    persist();
    return { best, reward };
  }
  private climbEnd(m: number, gems: number) {
    const { best, reward } = this.bankClimb(m, gems);
    this.show(`<div class="panel split"><h2>${best ? `<span class="new">${this.t('Новый рекорд!', 'New best!')}</span>` : this.t('Чвак.', 'Splat.')}</h2><div class="huge">${m} ${this.t('м', 'm')}</div>
      <div class="facts"><span class="chip">${GEM}+${reward}</span><span class="chip">&nbsp;${this.t('рекорд', 'best')} ${save.climb} ${this.t('м', 'm')}</span><button class="chip go" id="rank" data-a="top" hidden></button></div>
      <button class="btn blue big" data-a="again">${I.again}${this.t('Ещё раз', 'Again')}</button>
      ${best ? this.storyButton() : ''}
      <div class="pair"><button class="btn" data-a="share">${I.send}${this.t('Вызов другу', 'Challenge')}</button><button class="btn teal" data-a="home">${I.home}${this.t('В меню', 'Menu')}</button></div></div>`, 'shade center', {
      top: () => this.board(this.daily ? 'day' : 'climb'), again: () => this.climb(this.daily), home: () => this.menu(),
      story: () => this.story({ top: this.daily ? this.t('Трасса дня', 'Daily route') : this.t('Новый рекорд', 'New best'), big: `${m} ${this.t('м', 'm')}`, ask: this.t('Обгонишь?', 'Beat me?'), caption: this.t('Обгонишь? 🧗', 'Beat me? 🧗') }),
      share: () => share(this.daily ? this.t(`Трасса дня в Stick With It: ${m} м. Она у всех одинаковая. Обгонишь?`, `Daily route in Stick With It: ${m} m. Same route for everyone. Beat me?`) : this.t(`Поднялся на ${m} м в Stick With It. Обгонишь?`, `I climbed ${m} m in Stick With It. Beat me?`)),
    }, () => this.menu());
    if (best) { sound.play('win'); haptic('success'); }
    this.rankRun(m);
    this.achievements();
  }
}
