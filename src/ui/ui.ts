/** All menus and the HUD. Plain DOM on top of the canvas; every string here is static or numeric. */
import { sound } from '../audio/audio.ts';
import { art } from '../core/pack.ts';
import { INK_COST } from '../game/game.ts';
import type { Game, Mark } from '../game/game.ts';
import { TWISTS } from '../game/tower.ts';
import { closeRun, loadBoard, loadPasses, loadProfile, loadTape, openRun, sendPass } from '../net/board.ts';
import { loadDare, markDare, sendDare } from '../net/dare.ts';
import { Link } from '../net/link.ts';
import { BOT_LOSS, BOT_WIN, PROTOCOL } from '../net/protocol.ts';
import type { Ask, BoardKind, BoardRow, BoardView, ClientMsg, Friend, Look, PassRow, LeagueView, Player, Profile, Refs, ServerMsg, Won } from '../net/protocol.ts';
import { Practice } from '../net/practice.ts';
import { TIERS, heightOf, rankName, rankOf } from '../net/rank.ts';
import { BOXES, HATS, HUNTED, JAR, LEAGUE, LUCK, PITY, PRICES, RANK_GIFTS, RARITY, REF, SKINS, TRAILS, WARES, WEEK, chancesOf, dealsOf, keyOf } from '../game/goods.ts';
import type { From, Shelf, Ware } from '../game/goods.ts';
import { LEVELS, PER_WORLD, WORLDS } from '../game/levels.ts';
import { ACHS, HOME, airLesson, boxes, buyBox, checkAchievements, earn, finishLevel, giftReady, heldRun, holdRun, homeStep, jarOf, leagueClaims, openBox, owns, parOf, persist, progress, progressGifts, rankGifts, refClaims, refCount, returning, save, setHome, setHunt, starsOf, streakDay, takeClaim, takeGift, today, totalStars, unlocked, wipe } from '../game/store.ts';
import type { Ach, Claim, Held, Present } from '../game/store.ts';
import { postStory } from '../platform/story.ts';
import type { Card } from '../platform/story.ts';
import { unpack } from '../game/tape.ts';
import type { Tape } from '../game/tape.ts';
import { addHome, appLink, askToWrite, canStory, closeApp, forgetMe, guardClose, openPage, haptic, homeStatus, inTelegram, initData, reportVisit, setBack, setHaptics, setRef, share, userLang } from '../platform/telegram.ts';
import { BIOMES } from '../render/atlas.ts';
import { badge } from './badge.ts';
import { CallCard } from './call.ts';
import { ChestShow, chestHtml } from './chest.ts';
import { EMOS, EMO_SOUND, emoAt, setLeft, setOf } from './emotes.ts';
import { act, face } from './face.ts';
import { Party } from './party.ts';
import { powerSvg } from './power.ts';
import { nextTarget } from './standing.ts';
import { ExitShow, GiftShow, exitHtml, giftHtml } from './shows.ts';

/** Whose run is on the screen. */
interface Star { name: string; look?: Look }
/** Somebody's climb behind a link: the tower to climb and the height to beat. */
interface Dare { code: string; tape: Tape; m: number; name: string; look: Look }
interface Result {
  day: number; best: number; board: BoardView | null; pending: boolean;
  last?: { m: number; reward: number; send: () => Promise<void>; story?: Card };
}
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
  star: '<svg viewBox="0 0 24 24"><path d="M12 3.8l2.55 5.17 5.7.83-4.12 4.02.97 5.68L12 16.82 6.9 19.5l.97-5.68L3.75 9.8l5.7-.83z"/></svg>',
  crew: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8.500" r="3.700"/><path d="M2.500 19.500c.5-4 3-6 6.500-6s6 2 6.500 6M18.500 7v7M15 10.500h7"/></svg>',
  mail: '<svg viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="15" rx="3"/><path d="m3 7 9 7 9-7"/></svg>',
  bell: '<svg viewBox="0 0 24 24"><path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 2h-15zM10 21h4"/></svg>',
  hat: '<svg viewBox="0 0 24 24"><path d="M3.500 18h17M6.500 18l1-10.500c3-1.500 6-1.500 9 0l1 10.500M7 13.500c3.500 1 6.500 1 10 0"/></svg>',
  drop: '<svg viewBox="0 0 24 24"><path d="M12 3.500c2 4 6.500 6.500 6.500 11a6.500 6.500 0 0 1-13 0c0-4.500 4.500-7 6.500-11z"/></svg>',
  trail: '<svg viewBox="0 0 24 24"><circle cx="17" cy="8" r="3.500"/><path d="M12.500 11L4 19.500M10.500 7.500L5 13M17 14.500L11.500 20"/></svg>',
  joy: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.500"/><path d="M8 13.500c1 4 7 4 8 0zM8.500 9.500h.01M15.500 9.500h.01"/></svg>',
  box: '<svg viewBox="0 0 24 24"><path d="M4 11V9a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v2M4 11h16v8H4zM10 11h4v3.500h-4z"/></svg>',
  yes: '<svg viewBox="0 0 24 24"><path d="M5 12.500l4.500 4.500L19 7.500" stroke-width="3.600"/></svg>',
  bot: '<svg viewBox="0 0 24 24"><rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 8V4.500M9.500 12.500v1.500M14.500 12.500v1.500M2.500 12v3.500M21.500 12v3.500"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="5.500" y="11" width="13" height="8.500" rx="2"/><path d="M8.500 11V8a3.500 3.500 0 0 1 7 0v3"/></svg>',
};
const pic = (n: string) => `<img src="${art(n)}" alt="">`;
/** Filled once the sprite pack is loaded. */
let GEM = '', STAR = '', CRYSTAL = '';
const CUP = '<svg class="cup" viewBox="0 0 24 24"><path class="f" d="M7 3h10v2h4c0 4.500-1.600 6.900-4.600 7.400-.8 1.600-1.900 2.500-3.200 2.800V18h3.300v2.800h-9V18h3.300v-2.800c-1.300-.3-2.400-1.200-3.200-2.800C4.600 11.900 3 9.500 3 5h4z"/></svg>';
const WORLD_BG = ['#d98247', '#2f7560', '#4f9cc4', '#75486a', '#4f3c78'];
/** Player names are the only foreign text in the interface. */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Look of the shop tiles for trails: colours of the streak and what flies in it. */
const STREAK: Record<string, [string, string, string]> = { '': ['#35dcff', '#1178ff', '💧'], bubble: ['#d9f8ff', '#6fd3f0', '🔵'], leaf: ['#c9f26b', '#5a9c2c', '🍃'], snow: ['#ffffff', '#8cc8f0', '❄️'], star: ['#fff0a0', '#f0a020', '⭐'], heart: ['#ffb0c8', '#ff3d6e', '❤️'], fire: ['#ffd23c', '#ff3d1f', '🔥'], bolt: ['#fff7b8', '#ffb800', '⚡'], rainbow: ['#ff5d7a', '#5d7aff', '🌈'], gem: ['#ffec8a', '#e09a12', '💰'], comet: ['#ffffff', '#7a5cff', '☄️'] };
/** Time left of a long wait: days and hours. */
const daysLeft = (ms: number, ru: boolean) => { const h = Math.ceil(ms / 3600_000), d = Math.floor(h / 24); return d ? `${d} ${ru ? 'д' : 'd'}${h % 24 ? ` ${h % 24} ${ru ? 'ч' : 'h'}` : ''}` : hours(ms, ru); };
const hours = (ms: number, ru: boolean) => { const m = Math.ceil(ms / 60000); return m > 90 ? `${Math.round(m / 60)} ${ru ? 'ч' : 'h'}` : `${m} ${ru ? 'мин' : 'min'}`; };
/** Headings of the shelves, by rarity. */
const RANGE: [string, string][] = [['Обычные', 'Common'], ['Редкие', 'Rare'], ['Эпические', 'Epic'], ['Легендарные', 'Legendary']];
/** Russian word for a number: 1 сундук, 2 сундука, 5 сундуков. */
const many = (n: number, one: string, few: string, lot: string) => (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 > 1 && n % 10 < 5 && (n % 100 < 10 || n % 100 > 20) ? few : lot);
type Tab = 'box' | Shelf;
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
  private room: { code: string; you: number; players: Player[]; live: boolean; round: number; over: boolean; rnd?: boolean; fr?: boolean } | null = null;
  private score: [number, number] = [0, 0];
  private view: 'menu' | 'crew' | 'week' | 'who' | 'lobby' | 'seek' | 'wait' | 'play' | 'end' | 'done' | 'home' | '' = '';
  /** What the server knows about the player. */
  private me = { tg: false, bell: false, refs: { code: '', by: '', list: [] } as Refs, won: [] as Won[] };
  private asks: Ask[] = [];
  /** Since when a random rival is being looked for, ms; 0 when not. */
  private seeking = 0; private seekers = 0; private nudged = 0;
  private peopleOnly = false;
  /** Fight against the bot, refereed on the phone. */
  private spar: Practice | null = null;
  /** Friendship with the last rival. */
  private gifts = 0;
  private prizes = 0;
  private pal: '' | 'sent' | 'wants' | 'both' = '';
  /** The scene on stage: a chest, a present, the rival's escape. */
  private vault: { tap?(): void; stop(): void } | null = null;
  /** The last leaderboard, to come back to the same place from a profile. */
  private seen: { key: string; v: BoardView } | null = null;
  private hats = new Map<string, string>();
  /** The match is decided and its result is about to appear. */
  private ending = false;
  private pending: Present[] = [];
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
      if (e.key === 'Escape' && this.g.mode !== 'menu' && this.g.mode !== 'duel') { if (this.g.watching) this.backTo?.(); else if (this.g.paused) this.resume(); else this.pause(); }
      if (e.key.toLowerCase() === 'r' && this.g.mode === 'level' && !this.g.paused && !this.g.sim.won) this.g.restart();
    });
    document.addEventListener('visibilitychange', () => {
      sound.suspend(document.hidden);
      if (!document.hidden && this.view === 'home') void this.homed();
      this.link.send({ t: 'away', on: document.hidden });
      if (document.hidden) reportVisit(progress());
      if (document.hidden && this.g.mode !== 'menu' && this.g.mode !== 'duel' && !this.g.watching && !this.g.paused && !this.g.sim.won && !this.g.sim.dead) this.pause();
    });
    // The phone may close the game at any moment.
    setInterval(() => { if (!this.g.paused) this.hold(); }, 1000);
    window.addEventListener('pagehide', () => this.hold());
    window.addEventListener('pagehide', (e) => { if (!e.persisted && this.room && !this.spar) this.link.bail(); });
    game.hooks = {
      net: () => {}, duelDead: () => {}, botDead: (m, k) => this.spar?.died(1, m, k),
      hud: () => this.hud(),
      scene: () => this.scene(),
      air: () => { if (!save.air) { save.air = true; persist(); } this.lesson(); },
      win: (gems, launches, ms) => this.win(gems, launches, ms),
      climbEnd: (m, gems) => this.climbEnd(m, gems),
      popped: () => this.hold(true),
      toast: (ru, en) => this.toast(this.t(ru, en)),
      passed: (m) => { const h = document.getElementById('hm'); if ((m.own || m.beat) && h) { h.classList.add('gold'); this.toast(m.beat ? `${esc(m.name)} ${this.t('позади!', 'is behind!')}` : this.t('Новый рекорд!', 'New best!'), STAR); } },
      tapeEnd: () => this.credits(),
      crystal: (n, paid) => { this.toast(`${this.t('Кристалл', 'Crystal')} №${n}  +${paid}`, CRYSTAL); this.achievements(); },
      full: (p) => this.boast(p),
    };
    game.hooks.net = (m, now) => this.tell(m, now);
    game.hooks.duelDead = (m, k) => this.tell({ t: 'dead', m, k, round: this.room?.round ?? 0 }, true);
    this.link = new Link(() => ({ t: 'hi', v: PROTOCOL, init: initData(), guest: this.guest(), skin: save.skin, hat: save.hat, trail: save.trail, lang: this.lang, room: this.link.room || undefined }));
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
    // Nobody sees the world behind a scene, and the scene gets the whole phone for itself.
    this.g.covered = cls === 'dark';
    this.screen.innerHTML = html;
    // Restart the entry animation even when one screen replaces another.
    this.screen.style.animation = 'none'; void this.screen.offsetWidth; this.screen.style.animation = '';
    this.actions = new Map(Object.entries(acts));
    this.view = '';
    this.vault?.stop(); this.vault = null;
    clearInterval(this.count);
    // Leaving the fitting room: back to own clothes.
    this.g.stage = null;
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
    return d;
  }
  private achievements() {
    checkAchievements().forEach((a, i) => setTimeout(() => { this.toast(`${this.t(a.ru, a.en)}  +${a.prize}`, STAR); sound.play('star', 1); }, 500 + i * 900));
    this.presents(progressGifts());
  }
  /** Everything about the current fight goes to its referee: the server or the training one. */
  private tell(m: ClientMsg, now = false) { if (this.spar) this.spar.send(m); else this.link.send(m, now); }
  /** Presents wait for a calm moment. */
  private presents(list: Present[]) {
    this.pending.push(...list);
    if (!this.pending.length || (this.g.mode !== 'menu' && this.view !== 'end' && this.view !== 'done')) return;
    const all = this.pending.splice(0);
    all.slice(0, 3).forEach((p, i) => setTimeout(() => this.boast(p), 400 + i * 1000));
    if (all.length > 3) setTimeout(() => this.toast(this.t(`И ещё подарков: ${all.length - 3}`, `And ${all.length - 3} more presents`), pic(BOXES[1].art)), 3400);
    this.pocket();
  }
  private boast(p: Present) { this.toast(`${esc(this.t(p.ru, p.en))}${p.drops ? ` +${p.drops}` : ''}${p.key ? ` · ${this.nameOf(p.key)}` : ''}`, p.box >= 0 ? pic(BOXES[p.box].art) : GEM); sound.play('buy'); haptic('success'); }
  private nameOf(key: string) { const [shelf, id] = key.split(':'), g = this.goods(shelf as Shelf).find((q) => q.id === id); return g ? this.t(g.ru, g.en) : ''; }
  private goods(shelf: Shelf): { id: string; ru: string; en: string }[] { return shelf === 'skin' ? SKINS : shelf === 'hat' ? HATS : shelf === 'trail' ? TRAILS : EMOS; }
  /** Keeps the number on the chest button true. */
  private pocket() {
    this.inbox();
    const n = document.getElementById('pocket'), k = boxes() + +giftReady();
    if (n) { n.textContent = String(k); n.hidden = !k; n.closest('.perk')!.classList.toggle('full', k > 0); }
    const c = document.getElementById('claims'), q = refClaims(this.me.refs).length;
    if (c) { const p = c.closest('.perk')!; c.textContent = String(q); c.hidden = !q; p.classList.toggle('gifts', q > 0); p.querySelector('small')!.textContent = q ? this.t('Забери подарок!', 'Take your gift!') : this.t('Позвать друга', 'Invite'); }
    const t = this.screen.querySelector<HTMLElement>('.dock [data-a=top]');
    if (t) { t.querySelector('i')?.remove(); if (leagueClaims(this.me.won).length) t.insertAdjacentHTML('beforeend', '<i>!</i>'); }
  }
  private inbox() {
    const badge = this.screen.querySelector<HTMLElement>('.profile-count');
    if (badge) {
      badge.hidden = !this.asks.length;
      badge.innerHTML = I.mail + this.asks.length;
      badge.setAttribute('aria-label', this.t(`Заявки в друзья, ${this.asks.length}`, `Friend requests, ${this.asks.length}`));
    }
    const list = this.screen.querySelector<HTMLElement>('.profile-asks'), friends = this.screen.querySelector<HTMLElement>('.profile-friends');
    if (list && friends) {
      const acts: Record<string, () => void> = {};
      list.innerHTML = this.requestRows(acts, () => this.myProfile());
      const rows = this.friendRows(acts, true);
      const empty = !initData() ? this.t('Друзья доступны в Telegram', 'Friends are available in Telegram')
        : !this.friends ? this.t('Подключаемся…', 'Connecting…')
        : this.t('Добавляй друзей после дуэли или из профиля игрока', 'Add friends after a duel or from a player’s profile');
      friends.innerHTML = `<h3>${this.t('Друзья', 'Friends')}${rows ? ' · ' + this.friends!.length : ''}</h3>${rows || `<p class="note">${empty}</p>`}`;
      acts.friends = () => friends.scrollIntoView({ block: 'start' });
      for (const [key, fn] of Object.entries(acts)) this.actions.set(key, fn);
      if (this.g.stage) {
        const { x, y } = this.profileSpot();
        this.g.stage.x = x / innerWidth; this.g.stage.y = y / innerHeight;
      }
    }
  }
  private wallet() { return `<span class="chip">${GEM}${save.drops}</span>`; }
  private header(title: string) { return `<div class="bar"><button class="btn teal ico" data-a="back" aria-label="${this.t('Назад', 'Back')}">${I.back}</button><h2>${title}</h2>${this.wallet()}</div>`; }

  /* ───────────── menu ───────────── */

  private result?: Result;

  startDay() {
    this.stale();
    const [day, best] = save.daily;
    if (heldRun(true)) { this.goOn(true); return; }
    if (day !== today() || !best) { this.climb(true); return; }
    this.result = { day, best, pending: false, board: null };
    this.menu();
  }

  private standing(r: Result) {
    const me = r.board?.me, unit = this.t('м', 'm');
    const title = !r.day ? this.t('Подъём', 'Climb') : r.day === today() ? this.t('Трасса дня', 'Daily route') : this.t('Прошлая трасса', 'Previous route');
    const best = Math.max(r.best, me?.v ?? 0);
    const place = me
      ? this.t(`${me.n}-е место <small>из ${r.board!.total}</small>`, `#${me.n} <small>of ${r.board!.total}</small>`)
      : `${best} ${unit}`;
    const note = me ? this.t(`В зачёте · ${me.v} м`, `Ranked · ${me.v} m`)
      : !initData() ? this.t('Рейтинг доступен в Telegram', 'Rankings available in Telegram')
      : r.pending ? this.t('Узнаём место…', 'Checking rank…') : this.t('Место не подтверждено', 'Rank unavailable');
    return `<span class="medal">${I.cup}</span><span class="standing-copy"><span>${title}</span>
      <strong>${place}</strong><span>${note}</span></span>${I.next}`;
  }

  private goal(r: Result) {
    const target = nextTarget(r.board, r.best);
    return target.place ? this.t(`${target.metres} м → №${target.place}`, `${target.metres} m → #${target.place}`)
      : this.t(`Цель · ${target.metres} м`, `Target · ${target.metres} m`);
  }

  private async updateStanding(r: Result, request: Promise<BoardView | null>, finish = false) {
    r.pending = true;
    const board = await request;
    if (this.result !== r) return;
    r.pending = false;
    r.board = board;
    if (this.view !== 'menu') return;
    const card = this.screen.querySelector('.standing'), goal = this.screen.querySelector('#target');
    if (card) card.innerHTML = this.standing(r);
    if (goal) goal.textContent = this.goal(r);
    if (finish && card && board?.me && !this.card.open && !document.hidden) {
      const me = board.me, before = this.beforeRun;
      const up = before && before.n > me.n ? before.n - me.n : 0;
      const held = before?.n === me.n && before.v === me.v;
      const title = up ? this.t('Ещё выше!', 'Moving up!') : held ? this.t('Держишься!', 'Holding steady!') : this.t('Поздравляем!', 'Congratulations!');
      const banner = document.createElement('div');
      banner.className = 'congrats';
      banner.innerHTML = `<b>${title}</b><span>${this.t(`Ты на ${me.n}-м месте!`, `You’re #${me.n}!`)}${up ? ` ↑${up}` : ''}</span>`;
      this.screen.querySelector('.grow')!.append(banner);
      banner.onanimationend = () => banner.remove();
      const medal = card.querySelector('.medal')!.getBoundingClientRect();
      card.classList.add('awarded');
      this.party.podium(medal.left + medal.width / 2, medal.top + medal.height / 2, me.n <= 3 && !held);
      sound.play(held ? 'star' : 'win'); haptic(held ? 'light' : 'success');
    }
  }

  menu(fresh = true, justFinished = false) {
    this.dared = null; this.stale();
    if (fresh || this.g.mode !== 'menu') this.g.playMenu();
    guardClose(false);
    const r = this.result, last = r?.last, held = r && heldRun(!!r.day);
    if (r && !justFinished && !r.pending && initData()) void this.updateStanding(r, this.closing.then(() => loadBoard(r.day ? 'day' : 'climb', r.day, false)));
    const next = this.nextLevel(), logo = ['Stick', 'With It'].map((w, j) => [...w].map((c, i) => (c === ' ' ? ' ' : `<span style="animation-delay:${-(i + j * 5) * 0.23}s">${c}</span>`)).join('')).join('<br>');
    this.show(`
      <div class="bar home-bar">${this.wallet()}<span class="chip">${STAR}${totalStars()}</span>
        <button class="chip profile-link" data-a="profile">${this.mini([save.skin, save.hat, save.trail])}<span>${this.t('Профиль', 'Profile')}</span><b class="profile-count" aria-live="polite" hidden></b></button>
      </div>
      ${r ? `<section class="summary pop">
        <button class="standing" data-a="standing" aria-live="polite">${this.standing(r)}</button>
        ${last ? `<div class="last-run"><span>${this.t('Забег', 'Run')} <b>${last.m} ${this.t('м', 'm')}</b></span>${GEM}+${last.reward}
          <button data-a="share">${I.send}${this.t('Вызов', 'Challenge')}</button>
          ${last.story && canStory() ? `<button data-a="story" aria-label="${this.t('В сторис', 'To story')}">${I.story}</button>` : ''}</div>` : ''}
      </section>` : `<h1 class="logo">${logo}</h1>`}<div class="grow"></div>
      <div class="perks">
        <button class="perk pop" data-a="crew"><span class="ic">${I.crew}</span><b>+${REF.drops}</b><i id="claims" hidden></i><small></small></button>
        <button class="perk chest pop" data-a="box"><img src="${art('chest')}" alt=""><i id="pocket"></i><small>${this.t('Сундуки', 'Chests')}</small></button>
      </div>
      <div class="menu">
        <button class="btn pink big play pop" data-a="duel" id="dz">${I.swords}<span>${this.t('Играть в дуэль', 'Play a duel')}<small></small></span>${I.next}</button>
        <div class="modes">
          ${r ? `<button class="btn blue pop" data-a="again">${held ? I.play : I.again}<span>${held ? this.t('Дальше', 'Resume') : this.t('Ещё раз', 'Again')}<small ${held ? '' : 'id="target"'}>${held ? held.m + this.t(' м', ' m') : this.goal(r)}</small></span></button>` :
            `<button class="btn blue pop" style="animation-delay:.05s" data-a="play">${I.play}<span>${this.t('Уровень', 'Level')}<small>${next + 1} ${this.t('из', 'of')} ${LEVELS.length}</small></span></button>`}
          <button class="btn pop" style="animation-delay:.1s" data-a="climb">${I.up}<span>${this.t('Подъём', 'Climb')}${heldRun(false) || heldRun(true) ? `<small class="held">${this.t('продолжить', 'continue')}</small>` : `<small>${save.climb ? save.climb + this.t(' м', ' m') : this.t('на рекорд', 'endless')}</small>`}</span></button>
          <button class="btn pop" style="animation-delay:.15s" data-a="free">${I.globe}<span>${this.t('Мир', 'World')}<small>${this.t('свободный', 'free roam')}</small></span></button>
        </div>
        <nav class="dock pop" style="animation-delay:.2s">
          ${([['levels', I.star, 'Уровни', 'Levels'], ['shop', I.shop, 'Магазин', 'Shop'], ['top', I.top, 'Лидеры', 'Leaders'], ['ach', I.cup, 'Награды', 'Awards'], ['set', I.gear, 'Настройки', 'Settings']] as const).map(([a, icon, ru, en]) => `<button data-a="${a}">${icon}${this.t(ru, en)}</button>`).join('')}
        </nav>
      </div>`, r ? 'clear results' : 'clear', {
      standing: () => this.board(r?.day ? 'day' : 'climb'),
      again: () => held ? this.goOn(!!r?.day) : this.climb(!!r?.day),
      share: () => void last?.send(), story: () => { if (last?.story) this.story(last.story); },
      duel: () => { this.duel(); askToWrite(); }, profile: () => this.myProfile(), play: () => this.level(next), climb: () => this.climbMenu(), free: () => this.free(), levels: () => this.levels(),
      top: () => this.board(leagueClaims(this.me.won).length ? 'week' : 'day'), shop: () => this.shop('skin'), box: () => this.shop('box'), crew: () => this.crew(() => this.menu(false)), ach: () => this.ach(), set: () => this.settings(() => this.menu(false)),
    }, null);
    this.view = 'menu';
    this.pocket(); this.radar(); this.presents(progressGifts());
    if (!justFinished) void this.icon();
  }

  /* ───────────── icon on the home screen ───────────── */

  /** Offers the icon once, from the second visit on, and hands over the chest when the icon came while nobody was looking. */
  private async icon() {
    if (save.got.includes(HOME.id)) return;
    const step = homeStep(save, await homeStatus(), returning);
    if (step === 'gift' && takeClaim(HOME)) this.presents([HOME]);
    // The player may be somewhere else by now: the offer waits for the next menu.
    if (step === 'offer' && !save.home && this.view === 'menu' && !this.card.open && !this.calls.length) { setHome(1); this.homeCard(); }
  }
  /** `asked`: the phone has been asked for the icon already. */
  private homeCard(asked = false) {
    const back = () => this.menu(false);
    this.show(`<div class="panel"><div class="shelf"><img class="app" src="./icon.png" alt="">${I.next}${pic(BOXES[HOME.box].art)}</div>
      <h2>${asked ? this.t('Иконка на месте?', 'Is the icon there?') : this.t('Сундук за иконку', 'A chest for an icon')}</h2>
      <p>${asked ? this.t('Тогда забирай сундук!', 'Then take your chest!') : this.t('Добавь игру на главный экран и получи редкий сундук. Играть можно будет в одно касание.', 'Add the game to your home screen and get a rare chest. Then it opens with one tap.')}</p>
      <button class="btn blue" data-a="${asked ? 'take' : 'add'}">${asked ? `${I.box}${this.t('Забрать сундук', 'Take the chest')}` : this.t('Добавить на экран', 'Add to screen')}</button>
      <button class="btn teal" data-a="${asked ? 'add' : 'back'}">${asked ? this.t('Добавить ещё раз', 'Add again') : this.t('Не сейчас', 'Not now')}</button></div>`, 'shade center', {
      back, take: () => void this.homed(true), add: () => {
        setHome(2); this.homeCard(true);
        addHome(() => { if (this.view === 'home') this.collect(HOME, back); else void this.icon(); }, () => { if (this.view === 'home') { back(); this.toast(this.t('Этот телефон не умеет добавлять иконки', 'This phone cannot add icons')); } });
      },
    }, back);
    this.view = 'home';
  }
  /** Back from the phone's own window, or the player says the icon is there. An iPhone cannot confirm it, so there the word of the player is enough. */
  private async homed(told = false) {
    const status = await homeStatus();
    if (this.view !== 'home' || save.home !== 2) return;
    if (status === 'added' || (told && status === 'unknown')) this.collect(HOME, () => this.menu(false));
    else if (told) { this.homeCard(); sound.play('deny'); this.toast(this.t('Иконки пока нет на экране', 'The icon is not there yet')); }
  }
  private nextLevel() { let i = 0; while (i < LEVELS.length - 1 && save.lv[i]) i++; return i; }

  /** Somebody is looking for a fight: the menu and the lobby say so. */
  private radar() {
    const b = document.getElementById('dz'), n = this.seekers;
    if (b) { b.classList.toggle('hot', n > 0); b.querySelector('small')!.textContent = n ? this.t('Соперник уже ждёт!', 'A rival is waiting!') : save.cups ? rankName(save.cups, this.lang === 'ru') : this.t('1 на 1 онлайн', '1 vs 1 online'); }
    const l = document.getElementById('near');
    if (l) l.textContent = n ? this.t(`ищут бой прямо сейчас: ${n}`, `looking for a fight now: ${n}`) : this.t('бой за кубки до двух побед', 'first to two wins, for cups');
    document.querySelector('[data-a=find]')?.classList.toggle('hot', n > 0);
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

  /* ───────────── shop ───────────── */

  /** The fitting room: things are tried on by the living hero above the shelves. */
  private shop(tab: Tab, pick = '', scroll = -1) {
    if (tab === 'box') { this.chests(); return; }
    if (this.g.mode !== 'menu') this.g.playMenu();
    const back = () => this.menu(false), worn = { skin: save.skin, hat: save.hat, trail: save.trail, emo: save.emo }[tab], sel = pick || worn, deals = this.deals();
    const acts: Record<string, () => void> = { back, ...this.tabActs() }, list = tab === 'emo' ? EMOS : this.goods(tab);
    const rows = list.map((g, i) => ({ g, i, w: WARES.find((q) => q.shelf === tab && q.id === g.id) }));
    const tile = ({ g, i, w }: (typeof rows)[number]) => {
      const own = owns(tab, g.id, w?.price ?? 0), deal = deals.find((d) => d.ware === w && !own);
      acts['b' + i] = () => {
        const y = this.screen.querySelector('.goods')!.scrollTop;
        if (own) { this.wear(tab, tab === 'emo' && worn === g.id ? '' : g.id); this.shop(tab, g.id, y); } else this.shop(tab, g.id, y);
        if (tab === 'emo') this.sample(i);
      };
      return `<button class="good r${w?.rarity ?? 0} ${sel === g.id ? 'on' : ''}" data-a="b${i}" style="--r:${w ? RARITY[w.rarity].c : 'transparent'}">${this.picture(tab, g.id)}<span class="nm">${this.t(g.ru, g.en)}</span>${this.price(w, own, tab === 'emo' ? !!worn && worn === g.id : worn === g.id, deal?.price)}${deal ? `<i class="off">−${deal.off}%</i>` : ''}</button>`;
    };
    // One shelf for each rarity: its colour and its price are read from the heading. The free thing comes first.
    const tiles = RARITY.map((q, r) => {
      const set = rows.filter((x) => (x.w?.rarity ?? 0) === r).sort((a, b) => +!!a.w - +!!b.w), all = set.filter((x) => x.w), have = all.filter((x) => owns(tab, x.g.id)).length;
      return set.length ? `<h3 class="range" style="--r:${q.c}">${this.t(...RANGE[r])}<i>${this.t(`${have} из ${all.length}`, `${have} of ${all.length}`)}</i><span>${r < 3 ? GEM + PRICES[r] : this.t('не продаются', 'not for sale')}</span></h3>${set.map(tile).join('')}` : '';
    }).join('');
    const g = list.find((q) => q.id === sel), w = WARES.find((q) => q.shelf === tab && q.id === sel), own = !g || owns(tab, sel, w?.price ?? 0), emo = tab === 'emo';
    this.show(this.header(this.t('Магазин', 'Shop')) + `<div class="window ${emo ? 'plain' : ''}">${emo ? `<div class="panel bare"><div class="ring"><div class="who" id="f0">${this.portrait(save.skin, save.hat, 'happy')}</div><div class="who" id="f1">${this.portrait('peach', 'cap', 'sad')}</div></div></div>` : ''}
        ${g && (sel || !emo) ? `<div class="tag"><b>${this.t(g.ru, g.en)}</b>${w ? `<small style="color:${RARITY[w.rarity].c}">${this.t(RARITY[w.rarity].ru, RARITY[w.rarity].en)}</small>` : ''}</div>` : `<div class="tag"><small>${this.t('Нажми на реакцию. Купленная всегда под рукой', 'Tap a reaction. A bought one is always at hand')}</small></div>`}</div>
      <div class="sheet">${this.tabs(tab)}<div class="scroll goods">${tiles}</div>${own ? '' : `<div class="buy">${this.buyButton(w!, deals.find((d) => d.ware === w)?.price, acts, tab)}</div>`}</div>`, 'stage', acts, back);
    const box = this.screen.querySelector('.goods')!;
    if (scroll >= 0) { box.scrollTop = scroll; this.screen.style.animation = 'none'; } else this.centre(box, '.good.on');
    if (!emo) {
      const q = this.screen.querySelector('.window')!.getBoundingClientRect();
      this.g.stage = { skin: tab === 'skin' ? sel : save.skin, hat: tab === 'hat' ? sel : save.hat, trail: tab === 'trail' ? sel : save.trail, x: (q.left + q.width / 2) / innerWidth, y: (q.top + q.height * 0.62) / innerHeight };
    }
  }
  /** Scrolls a list to one of its items, and nothing else around the list. */
  private centre(box: Element, q: string) {
    const r = box.querySelector(q)?.getBoundingClientRect(), b = box.getBoundingClientRect();
    if (r) box.scrollTop += r.top - b.top - (b.height - r.height) / 2;
  }
  private tabActs() { return { t_box: () => this.shop('box'), t_skin: () => this.shop('skin'), t_hat: () => this.shop('hat'), t_trail: () => this.shop('trail'), t_emo: () => this.shop('emo') }; }
  private tabs(on: Tab) {
    const n = boxes() + +giftReady();
    return `<nav class="shelves">${([['box', I.box, 'Сундуки', 'Chests'], ['skin', I.drop, 'Цвета', 'Colours'], ['hat', I.hat, 'Шапки', 'Hats'], ['trail', I.trail, 'Следы', 'Trails'], ['emo', I.joy, 'Реакции', 'Reactions']] as const).map(([k, icon, ru, en]) => `<button class="${k === on ? 'on' : ''}" data-a="t_${k}">${icon}${this.t(ru, en)}${k === 'box' && n ? `<i>${n}</i>` : ''}</button>`).join('')}</nav>`;
  }
  private deals() {
    if (save.deal[0] !== today()) { save.deal = [today(), [...save.own]]; persist(); }
    return dealsOf(...save.deal);
  }
  private picture(shelf: Shelf, id: string) {
    if (shelf === 'emo') return `<div class="emoji">${EMOS.find((e) => e.id === id)!.e}</div>`;
    if (shelf === 'hat') return `<div class="hatpic">${id ? `<img src="${this.g.gl.atlas.icon('hat_' + id)}" alt="">` : '—'}</div>`;
    if (shelf === 'trail') { const [a, b, e] = STREAK[id]; return `<div class="streak ${id === 'rainbow' ? 'rb' : ''}" style="--a:${a};--b:${b}"><i>${e}</i></div>`; }
    const s = SKINS.find((q) => q.id === id)!;
    return `<div class="face ${s.fx}" style="--a:${hex(s.a)};--b:${hex(s.b)}"></div>`;
  }
  private price(w: Ware | undefined, own: boolean, on: boolean, deal?: number) {
    if (on) return `<span class="cost has">${this.t('надето', 'wearing')}</span>`;
    if (own) return `<span class="cost has">${this.t('надеть', 'wear')}</span>`;
    if (w!.from) {
      const how: Record<From, string> = { box: keyOf(w!.shelf, w!.id) === save.hunt ? this.t('твоя цель', 'your target') : this.t('в сундуке', 'in chests'), ref: this.t('за друзей', 'for friends'), rank: this.t('за ранг', 'for a rank'), league: this.t('в лиге', 'in the league'), feat: this.t('за подвиг', 'for a feat') };
      return `<span class="cost how">${how[w!.from]}</span>`;
    }
    return deal ? `<span class="cost"><s>${w!.price}</s><em>${GEM}${deal}</em></span>` : `<span class="cost">${GEM}${w!.price}</span>`;
  }
  /** One clear action for the thing being tried on. */
  private buyButton(w: Ware, deal: number | undefined, acts: Record<string, () => void>, tab: Shelf) {
    const cost = deal ?? w.price, lack = cost - save.drops, key = keyOf(w.shelf, w.id), here = () => this.shop(tab, w.id);
    if (w.from) {
      const step = REF.steps.find((s) => s.key === key), tier = TIERS[RANK_GIFTS.findIndex((r) => r.key === key)], place = 1 + LEAGUE.findIndex((r) => r.key === key), a = ACHS.find((q) => q.key === key), n = step ? Math.min(refCount(this.me.refs), step.n) : 0;
      const aim = () => {
        const y = this.screen.querySelector('.goods')!.scrollTop;
        setHunt(key); sound.play('reveal', 2); haptic('success');
        this.shop(tab, w.id, y);
        this.toast(this.t('Следующая легендарка из сундука будет твоей целью', 'The next legendary from a chest will be your target'));
      };
      // What the button says and where it leads, for every way to get a thing.
      const ways: Record<From, () => [string, () => void]> = {
        box: () => (save.hunt === key ? [I.box + this.t('Твоя цель: к сундукам', 'Your target: to the chests'), () => this.shop('box')] : [I.star + this.t('Сделать целью', 'Make it my target'), aim]),
        ref: () => [I.crew + this.t(`Друзей в игре: ${n} из ${step!.n}`, `Friends in the game: ${n} of ${step!.n}`), () => this.crew(here)],
        rank: () => [I.cup + this.t(`За ранг «${tier.ru}»`, `For the ${tier.en} rank`), () => this.road(here)],
        league: () => [I.cup + this.t(`За ${place} место в лиге недели`, `For place ${place} in the weekly league`), () => this.board('week')],
        feat: () => [`${I.cup}<span>${a ? this.t(`Подвиг: ${a.dru[0].toLowerCase()}${a.dru.slice(1)}`, `Feat: ${a.den[0].toLowerCase()}${a.den.slice(1)}`) : this.t('За подвиг', 'For a feat')}${a ? `<small>${this.sofar(a)}</small>` : ''}</span>`, () => this.ach(here, key)],
      }, [label, go] = ways[w.from]();
      acts.buy = go;
      return `<button class="btn wide ${w.from === 'box' && save.hunt !== key ? 'blue' : 'teal'} ${w.from === 'feat' ? 'feat' : ''}" data-a="buy">${label}</button>`;
    }
    acts.buy = () => {
      if (save.drops < cost) { sound.play('deny'); haptic('error'); this.crew(() => this.shop(tab, w.id)); this.toast(this.t(`Не хватает ${cost - save.drops}`, `${cost - save.drops} more needed`), GEM); return; }
      const y = this.screen.querySelector('.goods')!.scrollTop;
      save.drops -= cost; save.own.push(keyOf(w.shelf, w.id)); this.wear(w.shelf, w.id);
      sound.play('buy'); sound.play('reveal', Math.min(2, w.rarity)); haptic('success');
      this.shop(tab, w.id, y);
      const q = this.screen.querySelector('.window')!.getBoundingClientRect();
      this.party.cheer(q.left + q.width / 2, q.top + q.height * 0.6, RARITY[w.rarity].c);
    };
    return lack > 0 ? `<button class="btn teal wide" data-a="buy">${this.t('Не хватает', 'You need')} ${GEM}${lack}</button>` : `<button class="btn blue wide" data-a="buy">${this.t('Купить', 'Buy')} ${GEM}${cost}</button>`;
  }
  /** How far a feat of stars or metres has come; its number is in the id. */
  private sofar(a: Ach) { const n = Number(a.id.slice(1)); return a.id[0] === 's' ? this.t(`${totalStars()} из ${n}`, `${totalStars()} of ${n}`) : this.t(`${Math.min(save.climb, n)} из ${n} м`, `${Math.min(save.climb, n)} of ${n} m`); }
  private wear(shelf: Shelf, id: string) {
    if (shelf === 'skin') save.skin = id; else if (shelf === 'hat') save.hat = id; else if (shelf === 'trail') save.trail = id; else save.emo = id;
    persist(); this.look();
  }
  /** Plays a reaction right in the shop. */
  private sample(i: number) { this.combo[0].n = 0; this.react(i, 0); }

  /* ───────────── chests ───────────── */

  private chests() {
    const back = () => this.menu(false), acts: Record<string, () => void> = { back, ...this.tabActs(), crew: () => this.crew(() => this.chests()), hunt: () => this.hunting() }, day = streakDay(), ready = giftReady(), ru = this.lang === 'ru';
    acts.gift = () => { const k = takeGift(); this.unpack(k); };
    const week = WEEK.map((k, i) => `<span class="${i + 1 < day || (i + 1 === day && !ready) ? 'had' : i + 1 === day ? 'now' : ''}"><img src="${art(BOXES[k].art)}" alt="">${i + 1}</span>`).join('');
    const rest = this.wanted(), cards = BOXES.map((b, k) => {
      const n = save.box[k];
      acts['c' + k] = () => {
        if (!save.box[k] && !buyBox(k)) { sound.play('deny'); haptic('error'); this.toast(this.t(`Не хватает ${b.price - save.drops}`, `${b.price - save.drops} more needed`), GEM); return; }
        this.unpack(k);
      };
      return `<button class="casket k${k} ${n ? 'have' : ''}" data-a="c${k}">${n ? `<i>${n}</i>` : ''}<img src="${art(b.art)}" alt=""><b>${this.t(b.ru, b.en)}</b>${rest ? `<small><em>${this.pct(chancesOf(k)[3])}</em>${this.t('легендарка', 'legendary')}</small><small>${this.t(`+${b.luck} удачи`, `+${b.luck} luck`)}</small>` : `<small><em>${this.pct(b.item * 100)}</em>${this.t('вещь', 'item')}</small>`}<span class="${n ? 'open' : ''}">${n ? this.t('Открыть', 'Open') : `${GEM}${b.price}`}</span></button>`;
    }).join('');
    const deals = this.deals().map((d, i) => {
      const own = save.own.includes(keyOf(d.ware.shelf, d.ware.id)), g = this.goods(d.ware.shelf).find((q) => q.id === d.ware.id)!;
      acts['d' + i] = () => this.shop(d.ware.shelf, d.ware.id);
      return `<button class="good r${d.ware.rarity}" data-a="d${i}" style="--r:${RARITY[d.ware.rarity].c}">${this.picture(d.ware.shelf, d.ware.id)}<span class="nm">${this.t(g.ru, g.en)}</span>${this.price(d.ware, own, false, d.price)}${own ? '' : `<i class="off">−${d.off}%</i>`}</button>`;
    }).join(''), night = new Date();
    night.setHours(24, 0, 0, 0);
    this.show(this.header(this.t('Магазин', 'Shop')) + `<div class="sheet full">${this.tabs('box')}<div class="scroll">
      <section class="daily ${ready ? 'ready' : ''}"><div class="week">${week}</div>${ready ? `<button class="btn blue wide" data-a="gift">${this.t('Сундук за сегодня', 'Chest of the day')}</button>` : `<p class="note">${this.t('Завтра будет новый сундук', 'A new chest comes tomorrow')}</p>`}</section>
      ${this.huntCard()}
      <div class="caskets">${cards}</div>
      ${this.odds()}
      ${this.jar(true)}
      ${deals ? `<h3 class="row">${this.t('Скидки дня', 'Deals of the day')}<small>${hours(+night - Date.now(), ru)}</small></h3><div class="deals">${deals}</div>` : ''}
      <button class="item call" data-a="crew">${I.crew}<div>${this.t('Позови друга', 'Invite a friend')}<small>${this.t(`+${REF.drops} капель и сундук`, `+${REF.drops} drops and a chest`)}</small></div><img src="${art('box2')}" alt=""></button></div></div>`, 'solid', acts, back);
  }
  private pct(n: number) { return `${Math.round(n * 10) / 10}%`.replace('.', this.lang === 'ru' ? ',' : '.'); }
  /** The legendary being hunted for and the luck that brings it closer. */
  private huntCard() {
    const w = HUNTED.find((q) => keyOf(q.shelf, q.id) === save.hunt), rest = this.wanted(), n = Math.max(1, Math.ceil((LUCK - save.luck) / BOXES[2].luck));
    if (!rest) return `<button class="hunt" data-a="hunt"><span class="quarry">${pic('star')}</span><div><b>${this.t('Все легендарки твои!', 'All legendaries are yours!')}</b><small>${this.t('В сундуках их больше не осталось', 'There are none left in the chests')}</small></div></button>`;
    return `<button class="hunt" data-a="hunt"><span class="quarry ${w ? '' : 'none'}">${w ? this.picture(w.shelf, w.id) : '?'}</span><div><small>${w ? this.t('Твоя цель', 'Your target') : this.t('Какую легендарку хочешь?', 'Which legendary do you want?')}</small><b>${w ? this.nameOf(save.hunt) : this.t('Выбери цель', 'Choose a target')}</b>
      <div class="prog"><i style="width:${Math.min(1, save.luck / LUCK) * 100}%"></i></div><small class="much">${this.t('Удача', 'Luck')} <em>${save.luck}/${LUCK}</em></small></div>${I.next}
      <p>${n === 1 ? this.t('Легендарка точно в следующем легендарном сундуке', 'A legendary is certain in the next legendary chest') : this.t(`Легендарка точно через ${n} ${many(n, 'легендарный сундук', 'легендарных сундука', 'легендарных сундуков')}`, `A legendary is certain within ${n} legendary chests`)}</p></button>`;
  }
  /** All legendaries of the chests: a tap makes one of them the target. */
  private hunting() {
    const back = () => this.chests(), acts: Record<string, () => void> = { back }, kind: Record<Shelf, string> = { skin: this.t('цвет', 'colour'), hat: this.t('шапка', 'hat'), trail: this.t('след', 'trail'), emo: this.t('реакция', 'reaction') };
    const tiles = HUNTED.map((w, i) => {
      const key = keyOf(w.shelf, w.id), own = owns(w.shelf, w.id), on = save.hunt === key;
      acts['q' + i] = () => { setHunt(key); sound.play('reveal', 2); haptic('success'); this.chests(); };
      return `<button class="good r3 ${on ? 'on' : ''}" data-a="q${i}" style="--r:${RARITY[3].c}" ${own ? 'disabled' : ''}>${this.picture(w.shelf, w.id)}<span class="nm">${this.nameOf(key)}</span><span class="cost ${on ? 'how' : 'has'}">${own ? `${I.yes}${this.t('твоя', 'yours')}` : on ? this.t('твоя цель', 'your target') : kind[w.shelf]}</span></button>`;
    }).join('');
    this.show(this.header(this.t('Моя цель', 'My target')) + `<div class="scroll goods"><p class="note">${!this.wanted() ? this.t('Все легендарки из сундуков уже твои!', 'All legendaries from chests are yours!') : this.t('Следующая легендарка из сундука будет именно той, что ты выберешь', 'The next legendary from a chest will be exactly the one you choose')}</p>${tiles}</div>`, 'solid', acts, back);
  }
  /** Whether the chests still hide a legendary for this player. */
  private wanted() { return HUNTED.some((w) => !owns(w.shelf, w.id)); }
  /** Honest chances of every chest, folded until somebody wants to know. */
  private odds() {
    const row = (name: string, f: (k: number) => string, c = '') => `<tr ${c ? `style="color:${c}"` : ''}><th>${name}</th>${BOXES.map((_, k) => `<td>${f(k)}</td>`).join('')}</tr>`, rest = this.wanted(), all = BOXES.map((_, k) => chancesOf(k));
    // With no legendary left its share goes to the epic things.
    if (!rest) for (const a of all) a[2] += a[3];
    return `<details class="odds"><summary>${this.t('Шансы в сундуках', 'Chances in chests')}</summary><table><tr><th></th>${BOXES.map((b) => `<td>${pic(b.art)}</td>`).join('')}</tr>
      ${RARITY.slice(0, rest ? 4 : 3).map((q, r) => row(this.t(q.ru, q.en), (k) => this.pct(all[k][r]), q.c)).join('')}${row(this.t('Без вещи', 'No item'), (k) => this.pct(100 - BOXES[k].item * 100))}${row(this.t('Капли', 'Drops'), (k) => BOXES[k].drops.join('–'))}</table>
      <p>${rest ? this.t(`Когда удача дойдёт до ${LUCK}, легендарка выпадет точно, и удача начнётся с нуля. `, `At ${LUCK} luck a legendary is certain, then luck starts from zero. `) : ''}${this.t(`После ${PITY} сундуков без вещи подряд следующий точно с вещью.`, `After ${PITY} chests in a row without an item the next one surely has it.`)}</p></details>`;
  }
  /** Drops of the day: the first ones count in full, a full jar gives a chest. */
  private jar(more = false) {
    const n = jarOf(), full = n >= JAR.size;
    return `<div class="jar ${full ? 'full' : ''}"><div><b>${full ? this.t('Копилка полна!', 'The jar is full!') : `${this.t('Копилка дня', 'Jar of the day')} <em>${n}/${JAR.size}</em>`}</b>${full ? `<small>${this.t('Дальше каждая пятая капля', 'From now on every fifth drop')}</small>` : `<div class="prog"><i style="width:${(n / JAR.size) * 100}%"></i></div>${more ? `<small>${this.t('Подъём, трасса дня, мир и дуэли. Полная копилка дарит сундук', 'Climb, daily route, world and duels. A full jar gives a chest')}</small>` : ''}`}</div>${pic(BOXES[JAR.box].art)}${full ? I.yes : ''}</div>`;
  }
  /** Opens a chest from the pocket; the loot is saved before the show starts. */
  private unpack(kind: number, home: () => void = () => this.chests()) {
    const had = save.drops, was = save.luck, aim = save.hunt, loot = openBox(kind);
    if (!loot) return;
    const it = loot.item, back = home, key = it && keyOf(it.shelf, it.id);
    const cheer = it?.rarity !== 3 ? '' : key === aim ? this.t('Твоя цель!', 'Your target!') : loot.sure ? this.t('Удача сработала!', 'Luck paid off!') : '';
    // Luck grows with every chest that has no legendary, as long as there is something to hunt for.
    const luck = loot.luck > was ? `<b>${this.t(`Удача ${was} → ${loot.luck} из ${LUCK}`, `Luck ${was} → ${loot.luck} of ${LUCK}`)}</b><div class="prog"><i style="--from:${(was / LUCK) * 100}%;--to:${(loot.luck / LUCK) * 100}%"></i></div>` : '';
    const text = it ? { cheer, tap: this.t('Стучи!', 'Knock!'), name: this.nameOf(key!), rarity: this.t(RARITY[it.rarity].ru, RARITY[it.rarity].en), pic: this.picture(it.shelf, it.id) } : { cheer, tap: this.t('Стучи!', 'Knock!'), name: '', rarity: '', pic: '' };
    this.show(`<div class="vault v${kind}" data-a="tap">${chestHtml(kind, `<span class="chip">${GEM}<b data-from="${had}">${had}</b></span>`, luck)}</div>`, 'dark', { tap: () => this.vault?.tap?.() }, back);
    const root = this.screen.querySelector<HTMLElement>('.vault')!;
    this.vault = new ChestShow(root, this.party, kind, loot, text, () => {
      const next = [2, 1, 0].find((k) => save.box[k] > 0), n = boxes();
      if (it) this.actions.set('wear', () => { this.wear(it.shelf, it.id); this.shop(it.shelf, it.id); });
      this.actions.set('next', () => { if (next !== undefined) this.unpack(next, home); });
      this.actions.set('ok', back);
      if (loot.refund) this.toast(this.t(`Такие вещи уже все твои, поэтому +${loot.refund}`, `You own all of these already, so +${loot.refund}`), GEM);
      root.querySelector('.acts')!.innerHTML = `${it ? `<button class="btn blue" data-a="wear">${it.shelf === 'emo' ? this.t('Взять с собой', 'Keep at hand') : this.t('Надеть', 'Wear')}</button>` : ''}${next !== undefined ? `<button class="btn ${it ? '' : 'blue'}" data-a="next">${this.t('Ещё сундук', 'Next chest')} (${n})</button>` : ''}<button class="btn teal" data-a="ok">${this.t('Готово', 'Done')}</button>`;
    });
  }

  /* ───────────── friends into the game ───────────── */

  /** Tells about presents that have come since the last look. */
  private herald() {
    const c = refClaims(this.me.refs), n = c.length;
    if (n > this.gifts && this.view !== 'crew' && (this.g.mode === 'menu' || this.view === 'end')) {
      const f = c.find((q) => q.kind === 'friend') ?? c[0];
      this.toast(f.kind === 'friend' ? this.t(`${esc(f.name)} в игре! Забери подарок`, `${esc(f.name)} is in the game! Take your present`) : this.t('Тебя ждёт подарок от друга!', 'A present from a friend is waiting!'), `<img src="${art('box2')}" alt="">`);
      sound.play('buy'); haptic('success');
    }
    this.gifts = n;
    const p = leagueClaims(this.me.won);
    if (p.length > this.prizes && this.view !== 'week' && (this.g.mode === 'menu' || this.view === 'end')) { this.toast(this.t(`${p[0].ru}! Забери приз`, `${p[0].en}! Take your prize`), '🏆'); sound.play('win'); haptic('success'); }
    this.prizes = p.length;
  }

  crew(back: () => void = () => this.menu(false)) {
    const { refs } = this.me, n = refCount(refs), on = inTelegram(), claims = refClaims(refs), acts: Record<string, () => void> = {
      back, send: () => share(this.t('💧 Держи сундук с подарком! Липкая капля, дуэли и куча угара. Заходи, сыграем 👇', '💧 Here is a gift chest for you! A sticky droplet, duels and lots of fun. Join me 👇')),
    };
    const take = claims.map((c, i) => {
      acts['g' + i] = () => this.collect(c, back);
      const [shelf, id] = (c.key ?? ':').split(':') as [Shelf, string];
      return `<div class="item claim" style="animation-delay:${i * 0.07}s">${c.kind === 'step' ? this.picture(shelf, id) : this.mini(c.look)}<div>${c.kind === 'step' ? this.nameOf(c.key!) : esc(c.name)}<small>${c.kind === 'step' ? this.t(c.ru, c.en) : c.kind === 'welcome' ? this.t('подарок для тебя', 'a present for you') : this.t('играет, забирай подарок!', 'plays, take your present!')}</small></div><button class="btn blue small" data-a="g${i}">${c.box >= 0 ? `<img src="${art(BOXES[c.box].art)}" alt="">` : ''}${this.t('Забрать', 'Take')}</button></div>`;
    }).join('');
    const steps = REF.steps.map((s) => { const [shelf, id] = s.key.split(':') as [Shelf, string], got = save.own.includes(s.key); return `<div class="goal ${got ? 'got' : ''}">${this.picture(shelf, id)}<b>${this.nameOf(s.key)}</b><div class="prog"><i style="width:${Math.min(1, n / s.n) * 100}%"></i></div><small>${got ? this.t('твоё!', 'yours!') : n >= s.n ? this.t('забери наверху!', 'take it above!') : this.t(`${n} из ${s.n} друзей`, `${n} of ${s.n} friends`)}</small></div>`; }).join('');
    const rows = refs.list.slice().reverse().filter((f) => !claims.some((c) => c.id === 'r:' + f.k)).sort((a, b) => +a.ok - +b.ok).map((f) => `<div class="item">${this.mini(f.look)}<div>${esc(f.name)}<small>${f.ok ? this.t('подарок получен', 'present taken') : this.t('ждём: пусть пройдёт 1-й уровень', 'waiting: level 1 is not finished yet')}</small></div>${f.ok ? I.yes : '<span>⏳</span>'}</div>`).join('');
    this.show(this.header(this.t('Позови друга', 'Invite a friend')) + `<div class="scroll">
      ${take ? `<section class="claims"><h3>🎁 ${this.t('Забери подарки', 'Take your presents')}</h3>${take}</section>` : ''}
      <div class="offer"><img src="${art('box2')}" alt=""><div><b>+${REF.drops} ${GEM}</b><small>${this.t('и редкий сундук за каждого друга', 'and a rare chest for every friend')}</small><small>${this.t(`Другу: сундук и +${REF.welcome}`, `Your friend gets a chest and +${REF.welcome}`)}</small></div></div>
      <div class="how"><p>${I.send}${this.t('Отправь ссылку', 'Send the link')}</p><p>${I.play}${this.t('Друг проходит 1-й уровень', 'Your friend finishes level 1')}</p><p>${I.box}${this.t('Забери подарок здесь', 'Take your present here')}</p></div>
      <button class="btn blue big wide ${take ? '' : 'hot'}" data-a="send">${I.send}${this.t('Отправить ссылку', 'Send the link')}</button>
      ${on ? '' : `<p class="note">${this.t('Подарки за друзей работают в Telegram', 'Presents for friends work in Telegram')}</p>`}
      ${rows ? `<h3>${this.t('Твои друзья', 'Your friends')}</h3>${rows}` : ''}
      <div class="goals">${steps}</div></div>`, 'solid', acts, back);
    this.view = 'crew'; this.gifts = claims.length;
  }
  /** The player takes a present: the friend brings it in person. */
  private collect(c: Claim, back: () => void) {
    const had = save.drops, cup = c.kind === 'league', icon = c.kind === 'home', solo = cup || icon || c.kind === 'step', home = cup || icon ? back : () => this.crew(back), fresh = !!c.key && !save.own.includes(c.key), [shelf, id] = (c.key ?? ':').split(':') as [Shelf, string];
    if (!takeClaim(c)) { home(); return; }
    if (cup) this.prizes = Math.max(0, this.prizes - 1); else if (!icon) this.gifts = Math.max(0, this.gifts - 1);
    // A second win brings no second laurels, so the chest takes their place.
    const thing = fresh ? `<div class="card">${this.picture(shelf, id)}</div>` : `<img src="${art(BOXES[c.box].art)}" alt="">`;
    this.show(giftHtml({ mine: this.portrait(save.skin, save.hat, 'happy'), his: solo ? '' : this.portrait(c.look[0], c.look[1], 'happy'), wallet: `<span class="chip">${GEM}<b>${had}</b></span>`, drops: c.drops, had, prize: thing }), 'dark', { ok: home }, home);
    const root = this.screen.querySelector<HTMLElement>('.gift')!;
    root.querySelector('h2 small')!.textContent = solo ? this.t(c.ru, c.en) : c.name;
    root.querySelector('h2 b')!.textContent = cup ? this.t('Приз твой!', 'The prize is yours!') : icon ? this.t('Сундук твой!', 'The chest is yours!') : c.kind === 'step' ? this.nameOf(c.key!) : c.kind === 'welcome' ? this.t('дарит тебе подарок!', 'has a present for you!') : this.t('теперь в игре!', 'is in the game!');
    this.vault = new GiftShow(root, this.party, { mine: '', his: solo ? '' : '1', wallet: '', drops: c.drops, had, prize: '' }, () => {
      this.actions.set('open', () => this.unpack(c.box, home));
      this.actions.set('wear', () => { this.wear(shelf, id); this.shop(shelf, id); });
      root.querySelector('.acts')!.innerHTML = `${c.box >= 0 ? `<button class="btn blue big hot" data-a="open">${this.t('Открыть сундук', 'Open the chest')}</button>` : ''}${fresh ? `<button class="btn ${cup ? '' : 'blue big'}" data-a="wear">${this.t('Надеть', 'Wear')}</button>` : ''}<button class="btn teal" data-a="ok">${this.t('Потом', 'Later')}</button>`;
    });
  }

  private ach(back = () => this.menu(false), aim = '') {
    const gift = (key: string) => { const [shelf, id] = key.split(':') as [Shelf, string]; return this.picture(shelf, id); };
    this.show(this.header(this.t('Достижения', 'Achievements')) + `<div class="scroll">${ACHS.map((a) => `<div class="item ${save.ach.includes(a.id) ? '' : 'off'} ${a.key ? 'prized' : ''} ${aim && a.key === aim ? 'me' : ''}">${STAR}<div>${this.t(a.ru, a.en)}<small>${this.t(a.dru, a.den)}</small></div><span class="cost">${a.key ? gift(a.key) : ''}+${a.prize}</span></div>`).join('')}
      <div class="item"><div>${this.t('Прыжков', 'Launches')}<small>${this.t('Лопнул', 'Pops')}: ${save.stat.deaths} · ${this.t('капель собрано', 'drops collected')}: ${save.stat.gems}</small></div><span>${save.stat.launch}</span></div></div>`, 'solid', { back }, back);
    this.centre(this.screen.querySelector('.scroll')!, '.me');
  }

  private settings(back: () => void) {
    const row = (k: 'snd' | 'mus' | 'vib' | 'inv' | 'ghost', ru: string, en: string, dru = '', den = '') => `<button class="item" data-a="${k}" role="switch" aria-checked="${save.set[k]}" style="text-align:left"><div>${this.t(ru, en)}${dru ? `<small>${this.t(dru, den)}</small>` : ''}</div><span class="sw ${save.set[k] ? 'on' : ''}"></span></button>`;
    const flip = (k: 'snd' | 'mus' | 'vib' | 'inv' | 'ghost') => () => { save.set[k] = !save.set[k]; persist(); this.applySettings(); this.settings(back); };
    this.show(this.header(this.t('Настройки', 'Settings')) + `<div class="scroll">
      ${row('snd', 'Звуки', 'Sounds')}${row('mus', 'Музыка', 'Music')}${row('vib', 'Вибрация', 'Haptics')}
      ${row('inv', 'Прямое управление', 'Direct aiming', 'Куда тянешь, туда и летишь. Выключено — как рогатка', 'Fly where you drag. Off: pull back like a slingshot')}
      ${row('ghost', 'Призрак друга', "Friend's ghost", 'Бежит рядом, когда ты принял вызов', 'Runs beside you when you take a challenge')}
      <button class="item" data-a="lang" style="text-align:left"><div>${this.t('Язык', 'Language')}</div><span>${this.t('Русский', 'English')}</span></button>
      <div class="legal"><button data-a="privacy">${this.t('Конфиденциальность', 'Privacy')}</button><button data-a="terms">${this.t('Условия', 'Terms')}</button><button data-a="erase">${this.t('Удалить мои данные', 'Delete my data')}</button></div></div>`, 'solid', {
      privacy: () => openPage(`privacy.html#${this.lang}`), terms: () => openPage(`terms.html#${this.lang}`), erase: () => this.erase(back),
      back, snd: flip('snd'), mus: flip('mus'), vib: flip('vib'), inv: flip('inv'), ghost: flip('ghost'),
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
    const back = () => this.menu(false), best = save.daily[0] === today() ? save.daily[1] : 0, free = heldRun(false), route = heldRun(true), twist = this.t(TWISTS[today() % TWISTS.length].ru, TWISTS[today() % TWISTS.length].en);
    // A climb that waits goes on with one tap; the small button starts anew.
    const row = (h: Held | null, a: string, cls: string, icon: string, name: string, small: string) => (h ? `<div class="again"><button class="btn ${cls}" data-a="${a}">${I.play}<span>${this.t('Продолжить', 'Continue')}: ${h.m} ${this.t('м', 'm')}<small>${name}</small></span></button><button class="btn teal ico" data-a="${a}0" aria-label="${this.t('Начать заново', 'Start over')}">${I.again}</button></div>` : `<button class="btn ${cls}" data-a="${a}">${icon}<span>${name}<small>${small}</small></span></button>`);
    this.show(`<div class="panel"><h2>${this.t('Подъём', 'Climb')}</h2><p>${this.t('Снизу лава. Каждые 100 м новая зона.', 'Lava is rising. A new zone every 100 m.')}</p>
      ${row(free, 'run', 'blue', I.up, free ? this.t('Забег на рекорд', 'Record run') : this.t('Новый забег', 'New run'), `${this.t('рекорд', 'best')} ${save.climb} ${this.t('м', 'm')}`)}
      ${row(route, 'day', '', I.cup, this.t('Трасса дня', 'Daily route'), `${twist}${best ? ` · ${best} ${this.t('м', 'm')}` : ''}`)}
      <button class="btn teal" data-a="top">${I.top}${this.t('Таблица лидеров', 'Leaderboard')}</button>
      <button class="btn teal" data-a="back">${this.t('Назад', 'Back')}</button></div>`, 'shade center', { top: () => this.board('day'), run: () => (free ? this.goOn(false) : this.climb(false)), day: () => (route ? this.goOn(true) : this.climb(true)), run0: () => this.climb(false), day0: () => this.climb(true), back }, back);
  }
  private climb(daily: boolean) {
    this.dared = null; this.stale();
    if (heldRun(daily)) { this.anew(daily); return; }
    this.daily = daily; this.day = today(); this.run = this.open(daily ? this.day : 0); this.g.playClimb(daily, this.day); guardClose(true); this.hudScreen(); this.goals(daily);
  }

  /* ───────────── a climb that waits ───────────── */

  /** The server knows one run of a player at a time, so a new one opens only after the old one is closed. */
  private closing: Promise<unknown> = Promise.resolve();
  private open(day: number, tape = '') { return this.closing.then(() => openRun(day, tape)); }
  /** Can the climb on screen be left and gone on with later? A challenge cannot: it is a race from the start to the end. */
  private get holds() { const g = this.g; return g.mode === 'climb' && !g.watching && !this.dared && g.height > 0; }
  /** Remembers the climb as it is now. A popped one is remembered too: closing the game in time does not undo the fall. */
  private hold(over = false) {
    const g = this.g;
    if (this.holds && (over || !g.sim.dead)) holdRun(this.daily, { t: g.record(), m: g.height, gems: g.sim.gems, day: this.daily ? this.day : 0, ...(over ? { over } : {}) });
  }
  private goOn(daily: boolean) {
    const h = heldRun(daily), q = h && unpack(h.t, true);
    if (!h || !q) { this.climbMenu(); return; }
    this.dared = null; this.daily = daily; this.day = h.day || today();
    this.run = this.open(h.day, h.t);
    this.g.resumeClimb(q); guardClose(true); this.hudScreen(); this.goals(daily);
    // Straight into a flight would be cruel: look around first.
    this.pause();
  }
  /** Counts a climb nobody will go on with, as if it had ended where it was left. */
  private finish(h: Held) {
    this.dared = null; this.daily = h.day > 0; this.day = h.day || today();
    holdRun(this.daily, null);
    const { reward } = this.bankClimb(h.m, h.gems);
    this.closing = closeRun(this.open(h.day, h.t), h.m, h.day, h.t);
    return reward;
  }
  /** Climbs that cannot go on: popped while the game was closing, yesterday's route, or a tower that has changed with an update. */
  private stale() {
    for (const daily of [false, true]) {
      const h = heldRun(daily);
      if (!h || (!h.over && (!daily || h.day === today()) && unpack(h.t, true))) continue;
      const n = this.finish(h);
      this.toast(`${daily ? this.t('Трасса дня', 'Daily route') : this.t('Прошлый забег', 'Last run')}: ${h.m} ${this.t('м', 'm')}, +${n}`, GEM);
      this.achievements();
    }
  }
  private anew(daily: boolean) {
    const h = heldRun(daily)!, back = () => this.climbMenu();
    if (this.g.mode !== 'menu') this.g.playMenu();
    this.show(`<div class="panel"><h2>${this.t('Начать заново?', 'Start over?')}</h2><p>${this.t(`Забег на ${h.m} м закончится. Капли и высоту засчитаем.`, `The run at ${h.m} m will end. Its drops and height will count.`)}</p>
      <button class="btn blue" data-a="go">${I.play}${this.t('Продолжить', 'Continue')}: ${h.m} ${this.t('м', 'm')}</button>
      <button class="btn" data-a="new">${I.again}${this.t('Начать заново', 'Start over')}</button>
      <button class="btn teal" data-a="back">${this.t('Назад', 'Back')}</button></div>`, 'shade center', { go: () => this.goOn(daily), new: () => { this.finish(h); this.climb(daily); this.achievements(); }, back }, back);
  }
  private beforeRun: BoardRow | null = null;
  /** Lines in the tower: friends, the nearest players above the own best and the leader. */
  private goals(daily: boolean) {
    const mine = daily ? (save.daily[0] === this.day ? save.daily[1] : 0) : save.climb, run = this.run;
    const own: Mark[] = mine > 20 ? [{ m: mine, name: this.t('Твой рекорд', 'Your best'), c: 0xffd257, own: true }] : [];
    this.beforeRun = null;
    this.g.setMarks(own);
    const kind = daily ? 'day' as const : 'climb' as const;
    void Promise.all([loadBoard(kind, this.day, true), loadBoard(kind, this.day, false)]).then(([fr, all]) => {
      if (this.run !== run || this.g.mode !== 'climb') return;
      this.beforeRun = all?.me ?? null;
      const rows = [...(fr?.top ?? []), ...(all?.top.filter((r) => r.v > mine).slice(-3) ?? []), ...(all?.top.slice(0, 1) ?? [])], seen = new Set<string>();
      const list = rows.filter((r) => !r.me && r.v > 20 && r.k && !seen.has(r.k) && seen.add(r.k)).sort((a, b) => a.v - b.v);
      // Labels of close results would lie on top of each other.
      const near: Mark[] = [...own];
      for (const r of list) if (near.length < 14 && near.every((q) => Math.abs(q.m - r.v) >= 3)) near.push({ m: r.v, name: r.name.slice(0, 16), c: SKINS.find((s) => s.id === r.look?.[0])?.a ?? 0x5ce1ff });
      this.g.setMarks(near);
    });
  }
  /* ───────────── leaderboard ───────────── */

  private board(kind: BoardKind, friends = false, scroll = 0) {
    const back = () => this.menu(this.g.mode !== 'menu'), unit = kind === 'rank' ? '' : this.t(' м', ' m');
    const tab = (k: BoardKind, ru: string, en: string) => `<button class="${k === kind ? 'on' : ''}" data-a="${k}">${this.t(ru, en)}</button>`;
    this.show(this.header(this.t('Лидеры', 'Leaders')) + `<div class="tabs">${tab('day', 'Сегодня', 'Today')}${tab('week', 'Неделя', 'Week')}${tab('climb', 'Рекорд', 'Best')}${tab('rank', 'Ранги', 'Ranks')}</div>
      <div class="scroll ranks" id="ranks"><p class="note">${this.t('Загрузка…', 'Loading…')}</p></div>
      <div class="foot"><div class="tabs"><button class="${friends ? '' : 'on'}" data-a="all">${this.t('Все', 'Everyone')}</button><button class="${friends ? 'on' : ''}" data-a="friends">${this.t('Друзья', 'Friends')}</button></div>
      <button class="btn blue wide" data-a="play">${kind === 'rank' ? `${I.swords}${this.t('В дуэль', 'Duel')}` : `${I.up}${kind === 'week' ? this.t('Трасса дня', 'Daily route') : this.t('Побить', 'Beat it')}`}</button></div>`, 'solid', {
      back, day: () => this.board('day', friends), week: () => this.board('week', friends), climb: () => this.board('climb', friends), rank: () => this.board('rank', friends),
      all: () => this.board(kind), friends: () => this.board(kind, true), play: () => (kind === 'rank' ? this.duel() : this.climb(kind !== 'climb')),
    }, back);
    if (kind === 'week') this.view = 'week';
    const box = document.getElementById('ranks')!;
    const row = (r: BoardRow) => {
      if (r.k) this.actions.set('w' + r.k, () => { const y = box.scrollTop; this.who(r.k!, r.name, r.look, () => this.board(kind, friends, y)); });
      if (r.tp) this.actions.set('v' + r.k, () => { const y = box.scrollTop; void this.watch(r.k!, kind === 'day' ? 'd' + today() : 'c', r, () => this.board(kind, friends, y)); });
      return `<button class="item rank ${r.me ? 'me' : ''} ${r.n < 4 ? 'p' + r.n : ''}" data-a="w${r.k}"><b>${r.n}</b>${this.mini(r.look)}<div>${esc(r.name)}${r.me ? ` <i>${this.t('это ты', 'you')}</i>` : r.fr ? ` <i>${this.t('друг', 'friend')}</i>` : ''}${r.days ? `<small>${this.t(`дней: ${r.days} из 7`, `days: ${r.days} of 7`)}</small>` : ''}</div>${kind === 'rank' ? badge(r.v) : ''}<span>${kind === 'rank' ? CUP : ''}${r.v}${unit}</span>${r.tp ? `<em class="see" role="button" aria-label="${this.t('Смотреть', 'Watch')}" data-a="v${r.k}">${I.play}</em>` : ''}</button>`;
    }, key = `${kind}${friends}`, draw = (v: BoardView | null) => {
      if (!v) { box.innerHTML = `<p class="note">${this.t('Нет связи с сервером', 'No connection')}</p>`; return; }
      const empty = !inTelegram() && friends ? this.t('Друзья видны в Telegram', 'Friends are shown in Telegram') : kind === 'day' ? this.t('Сегодня ещё никто не бежал. Будь первым!', 'Nobody has run today. Be the first!') : kind === 'week' ? this.t('На этой неделе ещё никто не бежал. Все призы свободны!', 'Nobody has run this week. All the prizes are free!') : this.t('Пока пусто. Будь первым!', 'Empty so far. Be the first!');
      box.innerHTML = (v.league ? this.leagueHead(v.league, friends ? null : v, () => this.board(kind, friends, box.scrollTop)) : '') + (v.top.length ? v.top.map(row).join('') + (v.me && v.me.n > v.top.length ? `<p class="note">···</p>${row(v.me)}` : '') : `<p class="note">${empty}</p>`);
    };
    // Back from a profile: the same list at the same place.
    if (scroll >= 0 && this.seen?.key === key) { draw(this.seen.v); box.scrollTop = scroll; }
    void this.closing.then(() => loadBoard(kind, today(), friends)).then((v) => {
      // The player may have switched tabs while the answer was on its way.
      if (!box.isConnected || (!v && this.seen?.key === key)) return;
      const y = box.scrollTop;
      if (v) this.seen = { key, v };
      draw(v); box.scrollTop = y;
    });
  }

  /** Above the weekly table: own prizes, what the first three get, how much time is left and who won last time. */
  private leagueHead(q: LeagueView, all: BoardView | null, back: () => void) {
    this.me.won = q.won;
    const claims = leagueClaims(q.won), acts = this.actions, ru = this.lang === 'ru';
    this.prizes = claims.length;
    const take = claims.map((c, i) => {
      acts.set('g' + i, () => this.collect(c, back));
      return `<div class="item claim trophy"><div>${this.t(c.ru, c.en)}<small>${this.t(`+${c.drops} капель, сундук и лавры`, `+${c.drops} drops, a chest and laurels`)}</small></div><button class="btn blue small" data-a="g${i}"><img src="${art(BOXES[c.box].art)}" alt="">${this.t('Забрать', 'Take')}</button></div>`;
    }).join('');
    const prizes = LEAGUE.map((p, i) => `<div class="p${i + 1}"><b>${i + 1}</b><img src="${this.hatIcon(p.key.slice(4))}" alt="${this.nameOf(p.key)}"><span>+${p.drops}${GEM}</span><img class="box" src="${art(BOXES[p.box].art)}" alt="${this.t(BOXES[p.box].ru, BOXES[p.box].en)}"></div>`).join('');
    const past = q.past.map((p, i) => { acts.set('z' + i, () => this.who(p.k, p.name, p.look, back)); return `<button data-a="z${i}">${['🥇', '🥈', '🥉'][i]} <span>${esc(p.name)}</span> <i>${p.v}${this.t(' м', ' m')}</i></button>`; }).join('');
    const me = all?.me, last = all?.top[LEAGUE.length - 1];
    const aim = me && me.n <= LEAGUE.length ? this.t(`Ты на <b>${me.n}</b> месте, приз твой, если не обгонят!`, `You are in place <b>${me.n}</b>: the prize is yours unless somebody beats you!`) : me && last ? this.t(`Ты на <b>${me.n}</b> месте, до приза <b>${last.v - me.v + 1} м</b>`, `You are in place <b>${me.n}</b>, <b>${last.v - me.v + 1} m</b> from a prize`) : '';
    return `${take ? `<section class="claims">${take}</section>` : ''}
      <section class="league"><header><h3>${this.t('Призы недели', 'Week prizes')}</h3><small>${this.t('ещё', 'left:')} ${daysLeft(Math.max(0, q.ends - Date.now()), ru)}</small></header>
      ${aim ? `<p class="aim">${aim}</p>` : ''}<div class="podium">${prizes}</div><p>${this.t('Беги трассу дня. Лучшие забеги каждого дня складываются.', 'Run the daily route. Your best runs of every day add up.')}</p></section>
      ${q.wait ? `<p class="note">${this.t('Считаем итоги прошлой недели, призы будут в понедельник после 12:00 по Москве', 'Last week is being counted, prizes come on Monday after 12:00 Moscow time')}</p>` : past ? `<div class="past"><small>${this.t('Прошлая неделя', 'Last winners')}</small>${past}</div>` : ''}`;
  }

  /* ───────────── player's page ───────────── */

  private myProfile(scroll = 0) {
    this.toasts.querySelectorAll('.friend-notice').forEach(el => el.remove());
    this.who('me', this.t('Мой профиль', 'My profile'), [save.skin, save.hat, save.trail], () => this.menu(false), scroll);
  }

  private profileSpot() {
    const q = this.screen.querySelector('.window')!.getBoundingClientRect();
    return { x: q.left + q.width / 2, y: q.top + q.height * 0.64 };
  }

  /** The living blob of another player in the fitting room, with rank, records and everything worn. */
  private who(k: string, name: string, look: Look | undefined, back: () => void, scroll = 0) {
    const [skin, hat, trail] = look ?? ['drop', '', ''], ru = this.lang === 'ru', acts: Record<string, () => void> = { back };
    if (this.g.mode !== 'menu') this.g.playMenu();
    const things = ([['skin', skin], ['hat', hat], ['trail', trail]] as [Shelf, string][]).map(([shelf, id]) => {
      const w = WARES.find((q) => q.shelf === shelf && q.id === id);
      return `<div class="good still" style="--r:${w ? RARITY[w.rarity].c : 'transparent'}">${this.picture(shelf, id)}<span class="nm">${id || shelf === 'skin' ? this.nameOf(keyOf(shelf, id)) : shelf === 'hat' ? this.t('без шапки', 'no hat') : this.t('без следа', 'no trail')}</span><small style="color:${w ? RARITY[w.rarity].c : 'var(--dim)'}">${w ? this.t(RARITY[w.rarity].ru, RARITY[w.rarity].en) : this.t('простое', 'plain')}</small></div>`;
    }).join('');
    this.show(`<div class="bar"><button class="btn teal ico" data-a="back" aria-label="${this.t('Назад', 'Back')}">${I.back}</button><h2>${esc(name)}</h2>${k === 'me' ? `<button class="chip" data-a="friends">${I.crew}${this.t('Друзья', 'Friends')}</button>` : ''}</div><div class="window"><div class="tag" id="wt" hidden></div></div>
      <div class="sheet who-is"><div class="scroll">${k === 'me' ? '<div class="profile-asks"></div>' : ''}<div id="wr" class="ghost meter"></div><div id="ws" class="facts4">${'<span class="ghost"></span>'.repeat(4)}</div>${k === 'me' ? '<section class="profile-friends"></section>' : ''}<h3>${this.t('На капле', 'Wearing')}</h3><div class="deals">${things}</div></div><div class="buy" id="wb"><span class="ghost"></span></div></div>`, 'stage', acts, back);
    this.view = 'who';
    if (k === 'me') this.inbox();
    const { x, y } = this.profileSpot(), best = Math.max(...([['skin', skin], ['hat', hat], ['trail', trail]] as const).map(([s, id]) => WARES.find((w) => w.shelf === s && w.id === id)?.rarity ?? 0));
    this.g.stage = { skin, hat, trail, x: x / innerWidth, y: y / innerHeight };
    this.party.cheer(x, y, RARITY[best].c); sound.play('air'); haptic('soft');
    const box = this.screen.querySelector('.who-is')!, acts2 = this.actions;
    const pane = box.querySelector('.scroll')!;
    if (scroll) pane.scrollTop = scroll;
    const local: Profile = { k, name, look: [skin, hat, trail], me: true, fr: false, cups: save.cups, peak: save.peak, place: 0,
      climb: save.climb, wins: save.stat.duel ?? 0, lv: save.lv.filter(l => l?.[0] & 1).length, stars: totalStars() };
    const fetchProfile = k === 'me' && !initData() ? Promise.resolve(null) : loadProfile(k);
    void fetchProfile.then((p) => { if (!box.isConnected) return;
      if (k === 'me' && p?.me) this.screen.querySelector('.bar h2')!.textContent = p.name;
      this.portfolio(k === 'me' ? (p?.me ? { ...p, lv: local.lv, stars: local.stars } : local) : p, ru);
      if (scroll) pane.scrollTop = scroll;
      if (p?.tp) acts2.set('film', () => void this.watch(p.k, 'c', p, () => this.who(k, name, look, back)));
      // The page has got its final height: the blob moves to the middle of what is left.
      const s = this.profileSpot();
      if (this.g.stage) { this.g.stage.x = s.x / innerWidth; this.g.stage.y = s.y / innerHeight; }
    });
  }
  private portfolio(p: Profile | null, ru: boolean) {
    const $ = (id: string) => document.getElementById(id)!, acts = this.actions;
    if (!p) { $('wr').outerHTML = `<p class="note">${this.t('Нет связи с сервером', 'No connection')}</p>`; $('ws').remove(); $('wb').innerHTML = ''; return; }
    const q = rankOf(p.cups), unit = this.t(' м', ' m');
    $('wr').outerHTML = `<div class="meter pop"><span class="em">${badge(p.cups)}</span><div><b>${rankName(p.cups, ru)}</b><div class="prog"><i style="width:${q.p * 100}%"></i></div><small>${CUP}<em data-n="${p.cups}"></em>${heightOf(p.peak) > heightOf(p.cups) ? ` · ${this.t('лучший', 'best')}: ${rankName(p.peak, ru)}` : ''}</small></div>${p.place ? `<strong class="${p.place < 4 ? 'new' : ''}">№${p.place}</strong>` : ''}</div>`;
    $('ws').innerHTML = ([[I.up, p.climb, unit, 'подъём', 'climb'], [I.swords, p.wins, '', 'победы', 'wins'], [I.play, p.lv, `/${LEVELS.length}`, 'уровни', 'levels'], [I.star, p.stars, `/${LEVELS.length * 3}`, 'звёзды', 'stars']] as const).map(([icon, n, u, a, b], i) => `<span class="pop ${!i && p.tp ? 'film' : ''}" ${!i && p.tp ? 'role="button" data-a="film"' : ''} style="animation-delay:${i * 0.05}s">${!i && p.tp ? I.play : icon}<b><em data-n="${n}"></em><u>${u}</u></b><small>${this.t(a, b)}</small></span>`).join('');
    const tag = [p.on ? `<i class="dot on"></i>${this.t('в игре', 'online')}` : '', p.me ? this.t('это ты', 'this is you') : p.fr ? this.t('друг', 'friend') : '', p.vs && p.vs[0] + p.vs[1] ? `${this.t('ваш счёт', 'your score')} <b>${p.vs[0]} : ${p.vs[1]}</b>` : ''].filter(Boolean).join(' · ');
    $('wt').innerHTML = tag; $('wt').hidden = !tag;
    // Numbers run up instead of just being there.
    const t0 = performance.now(), nums = [...this.screen.querySelectorAll<HTMLElement>('.who-is [data-n]')], run = () => {
      const u = Math.min(1, (performance.now() - t0) / 700), e = 1 - Math.pow(1 - u, 3);
      for (const n of nums) n.textContent = String(Math.round(+n.dataset.n! * e));
      if (u < 1 && nums[0]?.isConnected) requestAnimationFrame(run);
    };
    run();
    const asked = this.asks.some((a) => a.k === p.k);
    $('wb').innerHTML = '';
    if (p.me) { acts.set('own', () => this.shop('skin')); $('wb').innerHTML = `<button class="btn blue wide" data-a="own">${I.shop}${this.t('Сменить образ', 'Change the look')}</button>`; }
    else if (p.fr && p.id) { acts.set('fight', () => this.challenge(p.id!, p.name)); $('wb').innerHTML = `<button class="btn pink wide" data-a="fight">${I.swords}${this.t('Вызвать на дуэль', 'Challenge')}</button>`; }
    else if (this.me.tg) {
      acts.set('add', () => { const b = this.screen.querySelector<HTMLButtonElement>('[data-a=add]')!; this.link.send({ t: 'pal', k: p.k }); b.disabled = true; b.textContent = asked ? this.t('🤝 Теперь вы друзья', '🤝 You are friends now') : this.t('🤝 Предложение отправлено', '🤝 Offer sent'); sound.play('star', 1); haptic('success'); });
      $('wb').innerHTML = `<button class="btn pink wide" data-a="add" ${p.sent ? 'disabled' : ''}>${p.sent ? this.t('🤝 Предложение отправлено', '🤝 Offer sent') : asked ? this.t('🤝 Принять дружбу', '🤝 Accept friendship') : this.t('🤝 Добавить в друзья', '🤝 Add as a friend')}</button>`;
    }
    $('wb').querySelector('.btn')?.classList.add('pop');
  }
  private challenge(id: string, name: string) { if (this.g.mode !== 'menu') this.g.playMenu(); this.look(); this.waiting(`${this.t('Зовём', 'Calling')} ${name}…`, ''); this.link.send({ t: 'invite', id }); }


  /* ───────────── replays ───────────── */

  private passing: Promise<unknown> = Promise.resolve();
  private film: { tape: Tape; who: Star; back: () => void; dare: Dare | null } | null = null;

  /** Loads somebody's run and shows it. */
  private async watch(k: string, slot: string, who: Star, back: () => void) {
    const here = this.screen.firstElementChild, tape = unpack(await loadTape(k, slot));
    if (!here?.isConnected) return;
    if (tape) this.theatre(tape, who, back); else this.toast(this.t('Повтор не загрузился', 'The replay did not load'));
  }
  /** The run on the whole screen: nothing to control but the speed. A challenge can be taken at any moment. */
  private theatre(tape: Tape, who: Star, back: () => void, dare: Dare | null = null) {
    const out = () => { this.film = null; setHaptics(save.set.vib); this.g.playMenu(); back(); }, climb = tape.kind === 'c';
    this.film = { tape, who, back, dare }; setHaptics(false);
    this.g.playTape(tape, who.look ?? ['drop', '', '']);
    this.show(`<div class="hud"><button class="btn teal ico" data-a="back" aria-label="${this.t('Назад', 'Back')}">${I.back}</button><span class="chip star">${this.mini(who.look)}<b>${esc(who.name)}</b></span><span class="grow"></span>${climb ? '' : `<span class="chip" id="wl"></span>`}<button class="btn teal ico" id="rate" data-a="rate" aria-label="${this.t('Скорость', 'Speed')}">1×</button></div>
      ${climb ? `<div class="metres" style="top:calc(var(--top) + 66px)"><span id="hm">0</span><div class="powers" id="pw"></div></div>` : ''}${dare ? `<button class="btn blue beat" data-a="beat">${I.up}<span>${this.t('Побить', 'Beat it')}<small>${dare.m} ${this.t('м', 'm')}</small></span></button>` : ''}<div class="reel"><i></i></div>`, 'clear hudscreen', {
      back: out, beat: () => this.race(dare!), rate: () => { this.g.rate = this.g.rate >= 4 ? 1 : this.g.rate * 2; document.getElementById('rate')!.textContent = `${this.g.rate}×`; },
    }, out);
    this.toasts.textContent = '';
    this.hud();
  }
  /** The end of a replay. */
  private credits() {
    const f = this.film;
    if (!f) return;
    const { tape, who, back, dare } = f, climb = tape.kind === 'c', n = this.g.sim.launches, daily = climb && tape.n === today();
    const out = () => { this.film = null; setHaptics(save.set.vib); this.g.playMenu(); back(); };
    this.show(`<div class="panel"><div class="lead">${this.mini(who.look)}<h2>${esc(who.name)}</h2></div><div class="huge">${climb ? `${this.g.metres} ${this.t('м', 'm')}` : `${I.up}${n}`}</div>
      <button class="btn blue big" data-a="me">${climb ? I.up : I.play}${dare ? this.t('Побить', 'Beat it') : this.t('Теперь я', 'My turn')}</button>
      <div class="pair"><button class="btn" data-a="again">${I.again}${this.t('Ещё раз', 'Again')}</button><button class="btn teal" data-a="back">${this.t('Назад', 'Back')}</button></div></div>`, 'shade center', {
      back: out, again: () => this.theatre(tape, who, back, dare), me: () => { if (dare) { this.race(dare); return; } this.film = null; setHaptics(save.set.vib); if (climb) this.climb(daily); else this.level(tape.n, false); },
    }, out);
  }

  /* ───────────── challenges ───────────── */

  /** The challenge of the current run. */
  private dared: Dare | null = null;
  /** The tower of a challenge can be learned by heart, so it gives no records. Only the route of today is the same for everyone anyway. */
  private get counts() { return !this.dared || this.daily; }

  /** Entry point of a link: the run of a friend, then the race against it. */
  async dare(code: string) {
    const home = () => this.menu(false), retry = () => void this.dare(code), menu = `${I.home}${this.t('В меню', 'Main menu')}</button></div>`;
    this.show(`<div class="panel"><h2>${this.t('Загружаем забег…', 'Loading the run…')}</h2><div class="spin">${I.up}</div><button class="btn teal" data-a="home">${menu}`, 'shade center', { home }, home);
    const here = this.screen.firstElementChild, v = await loadDare(code);
    // The player did not wait and is already somewhere else.
    if (!here?.isConnected) return;
    const tape = v && v !== 'gone' ? unpack(v.t) : null;
    if (v && v !== 'gone' && tape?.kind === 'c') { const d: Dare = { code, tape, m: v.m, name: v.name, look: v.look }; this.theatre(tape, d, home, d); return; }
    this.show(v ? `<div class="panel"><h2>${this.t('Этот забег устарел', 'This run is out of date')}</h2><p>${this.t('Башня с тех пор изменилась, или забег удалён. Но подняться выше можно и сейчас.', 'The tower has changed since, or the run was deleted. You can still climb higher right now.')}</p><button class="btn blue" data-a="run">${I.up}${this.t('Новый забег', 'New run')}</button><button class="btn teal" data-a="home">${menu}`
      : `<div class="panel"><h2>${this.t('Нет связи с сервером', 'No connection')}</h2><button class="btn blue" data-a="retry">${I.again}${this.t('Ещё раз', 'Try again')}</button><button class="btn teal" data-a="home">${menu}`, 'shade center', { home, retry, run: () => this.climb(false) }, home);
  }
  /** The same tower with the ghost of the friend. Without a run on the server nothing reaches the leaderboard. */
  private race(d: Dare) {
    this.film = null; setHaptics(save.set.vib);
    this.dared = d; this.day = today(); this.daily = d.tape.n === this.day; this.run = this.daily ? this.open(this.day) : Promise.resolve('');
    this.g.playDare(d.tape, { name: d.name, look: d.look }, save.set.ghost); guardClose(true); this.hudScreen();
    this.g.setMarks([{ m: d.m, name: d.name.slice(0, 16), beat: true, c: SKINS.find((s) => s.id === d.look[0])?.a ?? 0x5ce1ff }]);
  }
  /** The run is over: lets the author know that the challenge was taken. */
  private settle(d: Dare, m: number) { markDare(d.code, 'play'); if (m > d.m) markDare(d.code, 'beat'); }
  /** Shares a run as a challenge, or as the plain link when there is no server to keep it. */
  private sender(tape: string, text: string, plain: () => string) {
    let code: Promise<string> | null = null;
    return async () => {
      const b = this.screen.querySelector<HTMLButtonElement>('[data-a=share]')!, label = b.innerHTML;
      b.disabled = true; b.textContent = this.t('Готовим…', 'Preparing…');
      // One request for the whole run: the second tap gets its code at once.
      const c = await (code ??= sendDare(tape));
      if (!c) code = null;
      b.disabled = false; b.innerHTML = label;
      // A window that opens over another screen or over a call would be a surprise.
      if (!b.isConnected || this.card.open) return;
      if (c) share(text, appLink('c_' + c)); else share(plain());
    };
  }

  /** How others have finished a level. */
  private passes(i: number, back: () => void) {
    if (this.g.mode === 'level') this.g.paused = true;
    const again = () => this.passes(i, back);
    this.show(this.header(`${i + 1}. ${this.t(LEVELS[i].ru, LEVELS[i].en)}`) + `<div class="scroll ranks"><div class="ranks" id="passes"><p class="note">${this.t('Загрузка…', 'Loading…')}</p></div></div>
      <div class="foot"><button class="btn blue wide" data-a="play">${I.play}${this.t('Играть', 'Play')}</button></div>`, 'solid', {
      back, play: () => this.level(i, false),
    }, back);
    const box = document.getElementById('passes')!;
    const row = (r: PassRow) => {
      this.actions.set('v' + r.k, () => void this.watch(r.k!, 'l' + i, r, again));
      return `<button class="item rank ${r.me ? 'me' : ''} ${r.n < 4 ? 'p' + r.n : ''}" data-a="v${r.k}"><b>${r.n}</b>${this.mini(r.look)}<div>${esc(r.name)}${r.me ? ` <i>${this.t('это ты', 'you')}</i>` : r.fr ? ` <i>${this.t('друг', 'friend')}</i>` : ''}</div><small>${r.t.toFixed(1)} ${this.t('с', 's')}</small><span>${I.up}${r.v}</span><em class="see">${I.play}</em></button>`;
    };
    void this.passing.then(() => loadPasses(i)).then((v) => {
      if (!box.isConnected) return;
      box.innerHTML = !v ? `<p class="note">${this.t('Нет связи с сервером', 'No connection')}</p>` : v.top.length ? v.top.map(row).join('') + (v.me && v.me.n > v.top.length ? `<p class="note">···</p>${row(v.me)}` : '') : `<p class="note">${this.t('Повторов пока нет. Твой будет первым!', 'No replays yet. Yours will be the first!')}</p>`;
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
    this.look();
    if (room && this.link.online) this.link.send({ t: 'join', code: room });
    if (room) this.waiting(this.t('Заходим в комнату…', 'Entering the room…'), ''); else this.lobby();
  }
  private look() { this.link.send({ t: 'look', skin: save.skin, hat: save.hat, trail: save.trail }); }
  private quitDuel() {
    this.ending = false;
    if (this.spar) { this.spar.stop(); this.spar = null; } else if (this.room || this.link.room) this.link.send({ t: 'leave' });
    if (this.seeking) { this.link.send({ t: 'seek', on: false }); this.seeking = 0; }
    this.link.room = ''; this.room = null; clearInterval(this.count);
  }

  private requestRows(acts: Record<string, () => void>, back: () => void) {
    const asks = this.asks.map((a, i) => {
      acts['y' + i] = () => this.link.send({ t: 'answer', k: a.k, yes: true });
      acts['n' + i] = () => this.link.send({ t: 'answer', k: a.k, yes: false });
      acts['z' + i] = () => this.who(a.k, a.name, a.look, back);
      return `<div class="item ask"><button class="peek" data-a="z${i}">${this.mini(a.look)}<div>${esc(a.name)}<small>${this.t('хочет дружить', 'wants to be friends')}</small></div></button><button class="btn blue small" data-a="y${i}" aria-label="${this.t('Принять', 'Accept')}">${I.yes}</button><button class="x" data-a="n${i}" aria-label="${this.t('Отклонить', 'Decline')}">×</button></div>`;
    }).join('');
    return asks ? `<h3>${this.t('Заявки в друзья', 'Friend requests')} · ${this.asks.length}</h3>${asks}` : '';
  }

  private friendRows(acts: Record<string, () => void>, profile: boolean) {
    return (this.friends ?? []).map((f, i) => {
      acts['f' + i] = () => this.challenge(f.id, f.name);
      if (f.k) acts['o' + i] = () => {
        const scroll = this.screen.querySelector('.scroll')!.scrollTop;
        this.who(f.k!, f.name, f.look, () => profile ? this.myProfile(scroll) : this.lobby());
      };
      if (!profile) acts['x' + i] = () => this.link.send({ t: 'unfriend', id: f.id });
      const status = f.on ? this.t('В игре', 'Online') : this.t('Не в игре', 'Offline');
      return `<div class="item"><button class="peek" data-a="o${i}">${this.mini(f.look, f.on)}<div>${esc(f.name)}<small>${profile ? status + ' ·' : this.t('победы', 'wins')} ${f.w} : ${f.l}</small></div></button><button class="btn pink small" data-a="f${i}">${I.swords}${this.t('В бой', 'Fight')}</button>${profile ? '' : `<button class="x" data-a="x${i}" aria-label="${this.t('Удалить из друзей', 'Remove friend')}">×</button>`}</div>`;
    }).join('');
  }

  private lobby() {
    this.toasts.querySelectorAll('.friend-notice').forEach(el => el.remove());
    const back = () => { this.quitDuel(); if (!inTelegram()) { this.link.close(); this.friends = null; } this.menu(this.g.mode !== 'menu'); }, on = this.link.online, acts: Record<string, () => void> = { back, invite: () => this.link.send({ t: 'create' }) };
    if (this.g.mode !== 'menu') this.g.playMenu();
    guardClose(false);
    Object.assign(acts, { find: () => this.seek(), road: () => this.road() });
    const rows = this.friendRows(acts, false);
    this.show(this.header(this.t('Дуэль', 'Duel')) + `<div class="scroll">
      ${this.requestRows(acts, () => this.lobby())}
      ${this.meter(save.cups)}
      <button class="btn blue big wide two" data-a="find">${I.swords}<span>${this.t('Найти соперника', 'Find a rival')}<small id="near"></small></span></button>
      <button class="btn pink wide" data-a="invite" ${on ? '' : 'disabled'}>${I.send}${on ? this.t('Позвать друга', 'Invite a friend') : this.t('Подключаемся…', 'Connecting…')}</button>
      <div class="how"><p>${I.up}${this.t('Продержись дольше', 'Outlast them')}</p><p>${I.ram}${this.t('Сбивай', 'Ram')}</p><p>${I.blot}${this.t(`${INK_COST} капли = клякса`, `${INK_COST} drops = ink`)}</p></div>
      ${rows ? `<h3>${this.t('Друзья', 'Friends')}</h3>${rows}` : `<p class="note">${inTelegram() ? this.t('Друзья появятся здесь', 'Friends will appear here') : this.t('Друзья и ранги сохраняются в Telegram', 'Friends and ranks are kept in Telegram')}</p>`}</div>`, 'solid', acts, back);
    this.view = 'lobby';
    this.radar();
    this.nextCall();
  }

  /** All ranks with their presents, the current one in the middle of the screen. */
  private road(back: () => void = () => this.lobby()) {
    const now = rankOf(save.cups).tier, ru = this.lang === 'ru';
    this.show(this.header(this.t('Ранги', 'Ranks')) + `<div class="scroll road">${TIERS.map((t, i) => {
      const g = RANK_GIFTS[i], [shelf, id] = (g.key ?? ':').split(':') as [Shelf, string];
      return `<div class="item tier ${i === now ? 'me' : i > now ? 'far' : ''}">${badge(i === now ? save.cups : t.at, i, i === now)}<div>${ru ? t.ru : t.en}<small>${i === now ? `${CUP}${save.cups}` : `${CUP}${t.at}`}</small></div>${g.key ? this.picture(shelf, id) : ''}${g.box >= 0 ? `<img src="${art(BOXES[g.box].art)}" alt="">` : ''}${save.peak >= t.at && i ? I.yes : ''}</div>`;
    }).reverse().join('')}</div><div class="foot"><p class="note">${this.t('Кубки дают дуэли со случайными игроками', 'Duels with random players bring cups')}</p><button class="btn blue wide" data-a="find">${I.swords}${this.t('Найти соперника', 'Find a rival')}</button></div>`, 'solid', { back, find: () => { this.duel(); this.seek(); } }, back);
    this.screen.querySelector('.tier.me')?.scrollIntoView({ block: 'center' });
  }

  /* ───────────── random rival ───────────── */

  seek() {
    const back = () => { this.quitDuel(); this.lobby(); };
    if (this.g.mode !== 'menu') this.g.playMenu();
    guardClose(false);
    if (!this.seeking) this.seeking = performance.now();
    this.link.send({ t: 'seek', on: true, bots: !this.peopleOnly });
    this.show(`<div class="search"><div class="sonar"><i></i><i></i><i></i>${this.portrait(save.skin, save.hat, 'happy')}</div>
      <h2>${this.t('Ищем соперника', 'Looking for a rival')}</h2><p class="clock">0:00</p>
      <button class="item bell" data-a="people" role="switch" aria-checked="${this.peopleOnly}">${I.crew}<div>${this.t('Только игроки', 'Players only')}<small>${this.peopleOnly ? this.t('Ждём игрока без ограничения времени', 'Wait for a player as long as it takes') : this.t('Если за несколько секунд пары нет, сыграешь с ИИ', 'If nobody joins in a few seconds, you’ll face AI')}</small></div><span class="sw ${this.peopleOnly ? 'on' : ''}"></span></button>
      <button class="btn" data-a="bot" id="bot" hidden>${I.bot}<span>${this.t('Разминка без кубков', 'Unranked warm-up')}<small>${this.t('тренировка с ИИ, поиск продолжится', 'play AI while the search continues')}</small></span></button>
      ${this.me.tg ? `<button class="item bell" data-a="bell" role="switch" aria-checked="${this.me.bell}">${I.bell}<div>${this.t('Звать в бой', 'Call me to fight')}<small>${this.t('бот напишет, когда кто-то ищет соперника', 'the bot writes when somebody needs a rival')}</small></div><span class="sw ${this.me.bell ? 'on' : ''}"></span></button>` : ''}
      <button class="btn teal" data-a="back">${this.t('Отмена', 'Cancel')}</button></div>`, 'solid center', {
      back, bot: () => this.sparring(),
      people: () => { this.peopleOnly = !this.peopleOnly; this.seek(); },
      bell: () => { this.me.bell = !this.me.bell; this.link.send({ t: 'bell', on: this.me.bell }); if (this.me.bell) askToWrite(); this.screen.querySelector('[data-a=bell] .sw')!.classList.toggle('on', this.me.bell); this.screen.querySelector('[data-a=bell]')!.setAttribute('aria-checked', String(this.me.bell)); },
    }, back);
    this.view = 'seek';
    let beat = 0;
    const tick = () => {
      const s = Math.floor((performance.now() - this.seeking) / 1000), c = this.screen.querySelector('.clock');
      if (!c) return;
      c.textContent = this.link.online ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : this.t('Подключаемся…', 'Connecting…');
      const b = document.getElementById('bot')!;
      if (s >= (this.peopleOnly ? 7 : 12) && b.hidden) { b.hidden = false; b.classList.add('pop'); }
      if (beat++ % 2 === 0) { sound.play('ping'); haptic('soft'); }
    };
    tick(); this.count = window.setInterval(tick, 1000);
  }
  /** A fight with the bot while the search goes on: a real rival takes over at any moment. */
  private sparring() {
    this.spar = new Practice({ id: '', name: '', skin: save.skin, hat: save.hat, trail: save.trail }, this.lang === 'ru', () => [this.g.metres, this.g.rival?.m ?? 0]);
    this.spar.onMessage = (m) => this.onNet(m);
    this.spar.start();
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
    if (!c || this.card.open || this.room?.live || this.ending) return;
    const g = this.g, running = g.mode !== 'menu' && g.mode !== 'duel', was = g.paused, f = this.friends?.find((q) => q.id === c.from.id);
    if (running) g.paused = true;
    const done = () => { this.calls = this.calls.filter((q) => q !== c); this.hangUp(); };
    // A replay is somebody else's climb: there is nothing to count.
    const climbing = () => g.mode === 'climb' && !g.watching && !g.sim.dead && g.metres > 0;
    // Back from a call into a flying blob would be cruel: land on the pause screen instead.
    this.unpause = () => { if (!running || was) return; if (g.sim.dead || g.sim.won || g.watching) g.paused = false; else this.pause(); };
    this.card.show({
      code: c.code, name: c.from.name, ru: this.lang === 'ru', score: f && f.w + f.l ? [f.w, f.l] : null,
      face: face(SKINS.find((q) => q.id === c.from.skin) ?? SKINS[0], c.from.hat && HATS.some((h) => h.id === c.from.hat) ? g.gl.atlas.icon('hat_' + c.from.hat) : '', 'happy'),
      note: !climbing() ? '' : this.holds ? this.t(`Забег подождёт: ${g.metres} м`, `Your run will wait: ${g.metres} m`) : this.counts ? this.t(`Забег засчитаем: ${g.metres} м`, `Your run will count: ${g.metres} m`) : this.t('Капли за забег останутся у тебя', 'You keep the drops of this run'),
      accept: () => {
        // The interrupted climb waits; a challenge cannot, so it counts as it is.
        if (this.holds) this.hold(); else if (climbing()) { if (this.dared) this.settle(this.dared, g.metres); this.bankClimb(g.metres, g.sim.gems); void closeRun(this.run, g.metres, this.daily ? this.day : 0, g.record()); }
        if (this.film) { this.film = null; setHaptics(save.set.vib); }
        this.dared = null; this.unpause = () => {};
        done();
        g.paused = false;
        this.quitDuel();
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
      case 'me': {
        this.me = { tg: m.tg, bell: m.bell, refs: m.refs, won: m.won ?? [] };
        setRef(m.refs.code);
        if (m.tg) { save.cups = m.cups; this.presents(rankGifts(m.peak)); persist(); this.herald(); }
        this.friends = m.friends; this.asks = m.asks;
        if (this.view === 'who') this.inbox();
        // The server has forgotten the search together with the lost connection.
        if (this.seeking) this.link.send({ t: 'seek', on: true, bots: !this.peopleOnly });
        if (this.view === 'lobby') this.lobby(); else if (this.view === 'crew') this.crew(this.backTo!); else if (this.view === 'menu') { this.pocket(); this.radar(); }
        break;
      }
      case 'friends': {
        const more = m.asks.some(a => !this.asks.some(old => old.k === a.k));
        this.friends = m.friends; this.asks = m.asks;
        this.inbox();
        if (this.view === 'lobby') { const y = this.screen.querySelector('.scroll')?.scrollTop ?? 0; this.lobby(); this.screen.querySelector('.scroll')!.scrollTop = more ? 0 : y; }
        break;
      }
      case 'seek':
        // One quiet hint for those who are browsing menus; nobody who plays is disturbed.
        if (m.n && !this.seekers && this.g.mode === 'menu' && this.view !== 'seek' && this.view !== 'menu' && this.view !== 'lobby' && !this.vault && performance.now() - this.nudged > 180_000) { this.nudged = performance.now(); this.toast(this.t('⚔️ Кто-то ищет соперника!', '⚔️ Somebody is looking for a rival!')); }
        this.seekers = m.n; this.radar();
        break;
      case 'pal':
        if (m.rival !== false) { this.pal = m.s; this.palButton(); }
        if (m.s === 'both') { this.toast(`🤝 ${esc(m.name)}: ${this.t('теперь вы друзья!', 'you are friends now!')}`); sound.play('win'); haptic('success'); if (this.room && m.rival !== false) this.room.fr = true; }
        else if (m.s === 'wants') {
          if (this.view !== 'lobby' && !this.screen.querySelector('.profile-asks')) this.toast(`${esc(m.name)} ${this.t('хочет дружить', 'wants to be friends')}`, I.mail).classList.add('friend-notice');
          sound.play('star', 1); haptic('medium');
        }
        break;
      case 'room': {
        const first = !r || r.code !== m.code;
        if (this.spar && m.code !== 'BOT') { this.spar.stop(); this.spar = null; this.toast(this.t('Соперник найден!', 'A rival is here!')); }
        if (m.rnd) this.seeking = 0;
        if (first) this.pal = '';
        this.link.room = this.spar ? '' : m.code;
        this.room = { ...(first ? { live: false, round: 0, over: false } : r), code: m.code, you: m.you, players: m.players, rnd: m.rnd, fr: m.fr };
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
        if (this.spar) break;
        this.bye();
        this.link.room = ''; this.room = null;
        if (this.ending) break;
        clearInterval(this.count);
        this.toast(this.t('Соперник вышел', 'Your rival has left'));
        if (this.view === 'end') { this.called = false; this.party.blaze(false); clearInterval(this.heart); this.screen.querySelector('.panel')?.classList.remove('called'); this.screen.querySelector('[data-a=again]')?.remove(); this.title(); } else this.lobby();
        break;
      case 'err':
        // Outside the duel screens a refused connection is nobody's business.
        if (m.e === 'auth') this.link.close();
        if (m.e === 'auth' && !this.room && this.view !== 'lobby' && this.view !== 'wait') break;
        if (m.e === 'wait' && this.view === 'who') { this.toast(this.t('На сегодня хватит предложений', 'Enough offers for today')); break; }
        this.link.room = ''; this.seeking = 0;
        if (this.spar) { this.spar.stop(); this.spar = null; }
        this.toast({ full: this.t('В комнате уже двое', 'The room is full'), gone: this.t('Эта комната уже закрыта', 'This room is closed'), auth: this.t('Открой игру заново из бота', 'Reopen the game from the bot'), wait: this.t('Подожди немного перед новым вызовом', 'Wait a little before calling again') }[m.e]);
        this.room = null; this.lobby();
        break;
      default: this.g.receive(m);
    }
  }

  private round(seed: number, ms: number) {
    const r = this.room!, rival = r.players[1 - r.you];
    this.g.playDuel(seed, r.you, rival, ms, r.round, !!this.spar); guardClose(true);
    this.toasts.textContent = '';
    const quit = () => this.surrender();
    this.show(`<div class="hud"><button class="btn teal ico" data-a="quit" aria-label="${this.t('Выйти', 'Leave')}">${I.home}</button><span class="grow"></span><div class="versus"><span><b id="n0"></b><i id="m0">0</i></span><em id="sc"></em><span><b id="n1"></b><i id="m1">0</i></span></div><span class="grow"></span><span class="ico"></span></div>
      <div class="count" id="count"></div><p class="quiet" id="quiet" hidden><i class="dot"></i>${this.t('Ждём соперника…', 'Waiting for the rival…')}</p><button class="btn pink ink" id="ink" data-a="ink" disabled>${I.blot}<span id="am"></span></button>${this.airHint()}${ms > 4600 ? this.meeting(r.players[r.you], rival, ms - 3200) : ''}`, 'clear', { quit, ink: () => this.g.throwInk() }, quit);
    this.view = 'play';
    document.getElementById('n0')!.textContent = this.t('Ты', 'You');
    document.getElementById('n1')!.textContent = rival.name;
    const end = performance.now() + ms, box = document.getElementById('count')!;
    let last = -1;
    clearInterval(this.count);
    const quiet = document.getElementById('quiet')!, tick = () => {
      if (last === 0) { quiet.hidden = this.g.silence < 2500; return; }
      const left = Math.ceil((end - performance.now()) / 1000), n = Math.max(0, Math.min(3, left));
      // The introduction of the rivals comes first.
      if (left > 3 && ms > 4600) return;
      if (n === last) return;
      last = n;
      box.innerHTML = n > 0 ? `<b>${n}</b><small>${this.t('Потяни назад и отпусти', 'Pull back and let go')}</small>` : `<b>${this.t('Вверх!', 'Go!')}</b>`;
      sound.play(n > 0 ? 'tap' : 'win'); haptic(n > 0 ? 'light' : 'success');
      if (n <= 0) { last = 0; setTimeout(() => { box.innerHTML = ''; }, 700); }
    };
    tick(); this.count = window.setInterval(tick, 60);
    this.duelHud();
    if (ms > 4600) {
      const v = this.screen.querySelector<HTMLElement>('.meet')!;
      v.querySelectorAll('.nm').forEach((e, i) => { e.textContent = i ? rival.name : this.t('Ты', 'You'); });
      sound.play('found'); haptic('heavy');
      setTimeout(() => { sound.play('boom'); haptic('heavy'); }, 420);
      setTimeout(() => v.remove(), ms - 3000);
    }
  }
  /** Two rivals slam into the screen before the first round. */
  private meeting(me: Player, foe: Player, ms: number) {
    const half = (p: Player, cls: string) => `<div class="side ${cls}">${this.portrait(p.skin, p.hat, 'happy')}<b class="nm"></b>${p.tg || p.bot ? `<span>${badge(p.cups ?? 0)}${rankName(p.cups ?? 0, this.lang === 'ru')}</span>` : ''}${p.bot ? `<small>${this.t('Соперник с ИИ', 'AI opponent')}${me.tg ? ` · +${BOT_WIN} / −${BOT_LOSS} 🏆` : ''}</small>` : ''}</div>`;
    return `<div class="meet" style="--T:${ms}ms">${half(me, 'l')}<i>VS</i>${half(foe, 'r')}</div>`;
  }
  private portrait(skin: string, hat: string, mood: 'happy' | 'sad') {
    return face(SKINS.find((q) => q.id === skin) ?? SKINS[0], this.hatIcon(hat), mood);
  }
  /** Lists show dozens of hats, so each picture is cut out once. */
  private hatIcon(id: string) {
    if (!id || !HATS.some((h) => h.id === id)) return '';
    let s = this.hats.get(id);
    if (!s) { s = this.g.gl.atlas.icon('hat_' + id); this.hats.set(id, s); }
    return s;
  }
  private mini(look: Look | undefined, on = false) { return `<span class="mini ${on ? 'on' : ''}">${this.portrait(look?.[0] ?? 'drop', look?.[1] ?? '', 'happy')}</span>`; }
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
    const fled = win && !!m.quit;
    this.g.endDuel(win);
    this.duelHud();
    document.getElementById('quiet')?.remove();
    if (!fled) { sound.play(win ? 'win' : 'deny'); haptic(win ? 'success' : 'error'); }
    const line = `${m.m[u]} ${this.t('м', 'm')} : ${m.m[1 - u]} ${this.t('м', 'm')}`;
    if (!m.over) {
      const box = document.getElementById('count');
      this.screen.querySelector('.dlg')?.remove();
      if (box) box.innerHTML = `<b class="${win ? 'new' : 'bad'}">${win ? this.t('Раунд твой!', 'Round won!') : this.t('Раунд проигран', 'Round lost')}</b><small>${line}</small>`;
      return;
    }
    const r = this.room!, spar = !!this.spar, was = save.cups;
    if (rival.bot) rival.bot.vs[win ? 0 : 1]++;
    const full = spar ? (win ? 10 : 3) : r.rnd ? (win ? 40 : 10) : win ? 30 : 8;
    if (m.cups) { save.cups = m.cups[u]; if (heightOf(save.cups) > heightOf(was)) this.pending.push(...rankGifts(Math.max(save.peak, save.cups))); }
    // Duels never end, and a friend may lose on purpose, so they pay through the jar of the day.
    const { paid: prize, full: gift } = earn(full);
    if (gift) this.pending.push(gift);
    if (win && !spar) save.stat.duel = (save.stat.duel ?? 0) + 1;
    persist();
    // The rival may leave before the panel is up, and the world with it: remember the looks now.
    const his = this.g.rival?.skin ?? SKINS[2];
    this.ending = true;
    const result = () => {
      if (!this.ending) return;
      this.ending = false;
      if (this.room && !this.room.over) return;
      const back = () => { this.quitDuel(); this.lobby(); }, acts: Record<string, () => void> = {
        back, again: () => {
          this.asked = true;
          this.tell({ t: 'again' }, true);
          this.party.blaze(false); clearInterval(this.heart);
          const b = this.screen.querySelector<HTMLButtonElement>('[data-a=again]')!;
          b.disabled = true; b.classList.remove('lit'); b.classList.add('wait');
          b.textContent = this.called || rival.bot ? this.t('Погнали!', 'Here we go!') : this.t('Ждём ответа…', 'Waiting for an answer…');
          sound.play(this.called ? 'fire' : 'ignite'); haptic('heavy');
        },
        story: () => this.story({ top: this.t('Победа в дуэли', 'Duel won'), big: `${m.score[u]} : ${m.score[1 - u]}`, ask: this.t('Кто следующий?', 'Who is next?'), caption: this.t('Кто следующий? ⚔️', 'Who is next? ⚔️') }),
        share: () => share(win ? this.t(`Победил в дуэли ${m.score[u]}:${m.score[1 - u]} в Stick With It. Кто следующий?`, `Won a duel ${m.score[u]}:${m.score[1 - u]} in Stick With It. Who is next?`) : this.t('Меня только что размазали в Stick With It. Отомсти за меня!', 'I just got splattered in Stick With It. Avenge me!')),
      };
      const set = setOf(Date.now()), mine = emoAt(save.emo);
      if (mine >= 0 && !set.includes(mine)) set.push(mine);
      for (const i of set) acts['e' + i] = () => { this.tell({ t: 'emo', e: i }, true); this.react(i, 0); };
      Object.assign(acts, { find: () => { this.quitDuel(); this.seek(); }, pal: () => this.link.send({ t: 'pal' }), road: () => { this.quitDuel(); this.road(); } });
      const brag = `<button class="btn" data-a="share">${I.send}${this.t('Похвастаться', 'Share')}</button>`, leave = `<button class="btn teal" data-a="back">${this.t('Выйти', 'Leave')}</button>`;
      // Strangers may become friends; those who already are, and guests, get the usual buttons.
      const maybe = r.rnd && !r.fr && rival.tg && this.me.tg;
      if (rival.bot) acts.scout = () => this.scout(rival, m.m[1 - u]);
      this.show(`<div class="panel split over"><h2 id="title"></h2>
        <div class="ring"><div class="who" id="f0">${face(this.g.skin(), this.hatIcon(save.hat), win ? 'happy' : 'sad')}<small></small></div><div class="mid"><div class="huge">${m.score[u]}:${m.score[1 - u]}</div><span class="chip">${GEM}+${prize}</span></div><div class="who ${m.quit ? 'bye' : ''}" id="f1">${face(his, this.hatIcon(rival.hat), win ? 'sad' : 'happy')}<small></small></div></div>
        ${fled ? `<p class="note">${m.quit === 'lost' ? this.t('У соперника пропала связь', 'Your rival lost the connection') : this.t('Соперник покинул бой', 'Your rival has left the fight')}</p>` : ''}
        ${m.cups ? this.meter(was, m.diff![u]) : ''}
        ${spar || (r.rnd && !m.cups) ? `<p class="note">${spar ? this.t('Тренировка, без кубков', 'Training, no cups') : this.t('Этот бой был без кубков', 'No cups for this one')}</p>` : ''}
        ${prize < full ? `<p class="note">${this.t('Копилка полна, идёт каждая пятая капля', 'The jar is full, every fifth drop counts')}</p>` : ''}
        ${rival.bot ? `<button class="scout" data-a="scout">${I.bot}${this.t('Профиль соперника', 'Rival profile')} ›</button>` :
          `<div class="emotes">${set.map((i) => `<button data-a="e${i}" aria-label="${this.t(EMOS[i].ru, EMOS[i].en)}">${EMOS[i].e}</button>`).join('')}</div><p class="fresh">${this.t('новые через', 'new ones in')} ${hours(setLeft(Date.now()), this.lang === 'ru')}</p>`}
        ${this.room ? `<button class="btn blue big rematch" data-a="again"><span>${I.again}<em>${this.t('Реванш', 'Rematch')}</em></span></button>` : ''}
        ${maybe ? `<button class="btn pink" data-a="pal" id="pal"></button>` : win && !spar ? this.storyButton() : ''}
        <div class="pair">${r.rnd || spar ? `<button class="btn" data-a="find">${I.swords}${this.t('Другой соперник', 'New rival')}</button>` : brag}${leave}</div></div>`, 'shade center', acts, back);
      document.querySelector('#f0 small')!.textContent = this.t('Ты', 'You');
      document.querySelector('#f1 small')!.textContent = rival.name;
      if (rival.bot) document.getElementById('f1')!.dataset.a = 'scout';
      this.view = 'end'; this.won = win; this.foe = rival.name; this.asked = false;
      this.combo.forEach((c) => { c.n = 0; });
      this.title(); this.palButton();
      if (m.cups) this.climbMeter(was, save.cups);
      // The rival may have been faster than this very screen.
      if (this.called) this.ignite();
      this.nextCall();
      this.presents([]);
      this.achievements();
      if (!spar) setTimeout(askToWrite, 1500);
    };
    if (fled) this.escape(face(his, this.hatIcon(rival.hat), 'sad'), rival.name, m.quit === 'lost', result); else setTimeout(result, 1300);
  }
  private scout(p: Player, metres: number) {
    if (!p.bot || this.screen.querySelector('.dlg')) return;
    const dlg = document.createElement('div'), back = this.backTo, cups = p.cups ?? 0;
    const tip = {
      swift: this.t('Быстро прыгает с места. Подлови на приземлении!', 'Quick off the mark. Catch them as they land!'),
      precise: this.t('Долго целится. Сбей с опоры до прыжка!', 'Takes time to aim. Bump them off before takeoff!'),
      ink: this.t('Любит кляксы. Собирай капли первым!', 'Loves ink. Grab the drops first!'),
      bold: this.t('Рискует на дальних прыжках. Держись ближе к центру!', 'Takes risky long jumps. Stay near the centre!'),
    }[p.bot.style];
    dlg.className = 'screen shade center dlg';
    dlg.innerHTML = `<div class="panel dossier">${this.portrait(p.skin, p.hat, 'happy')}<h2>${esc(p.name)}</h2>
      <span class="chip">${this.t('Соперник с ИИ', 'AI opponent')} · ${rankName(cups, this.lang === 'ru')}</span>
      <div class="pair"><div>${this.t('Ваш счёт', 'Head-to-head')}<b>${p.bot.vs.join(' : ')}</b></div><div>${this.t('Последний раунд', 'Last round')}<b>${metres} ${this.t('м', 'm')}</b></div></div>
      <p>${tip}</p><button class="btn teal" data-a="dismiss">${this.t('К результатам', 'Back to results')}</button></div>`;
    const close = () => { dlg.remove(); this.backTo = back; setBack(back); };
    this.actions.set('dismiss', close);
    this.screen.append(dlg);
    this.backTo = close; setBack(close);
  }
  /** The rival has walked out in the middle of the fight: a little scene before the result. */
  private escape(his: string, name: string, lost: boolean, done: () => void) {
    const skip = () => (this.vault as ExitShow | null)?.tap();
    this.show(exitHtml(his, this.portrait(save.skin, save.hat, 'happy'), this.lang === 'ru', lost), 'dark', { skip }, skip);
    const root = this.screen.querySelector<HTMLElement>('.exit')!;
    root.querySelector('small')!.textContent = lost ? this.t(`${name}: пропала связь`, `${name}: connection lost`) : name;
    this.vault = new ExitShow(root, this.party, lost, done);
  }
  /** After the match: the rival hops off the result panel. */
  private bye() {
    const f = document.getElementById('f1');
    if (this.view !== 'end' || !f || f.classList.contains('bye')) return;
    const r = f.getBoundingClientRect();
    f.classList.add('bye', 'off');
    sound.play('air'); haptic('light');
    for (let i = 0; i < 9; i++) this.party.add(this.party.glow('#cfe3e8'), r.left + r.width / 2, r.top + r.height * 0.7, { vx: (i - 4) * 34, vy: -30 - (i % 3) * 30, s0: 12, s1: 40, s2: 56, T: 0.6 });
    this.party.wake();
  }

  /** Rank with the way to the next step; `diff` is what the match has brought. */
  private meter(cups: number, diff = 0) {
    const q = rankOf(cups);
    return `<button class="meter" data-a="road" id="meter"><span class="em">${badge(cups)}</span><div><b>${rankName(cups, this.lang === 'ru')}</b><div class="prog"><i style="width:${q.p * 100}%"></i></div><small>${CUP}<em>${cups}</em>${q.step ? ` / ${q.to}` : ''}</small></div>${diff ? `<strong class="${diff > 0 ? 'new' : 'bad'}">${diff > 0 ? '+' : '−'}${Math.abs(diff)}</strong>` : ''}</button>`;
  }
  /** Runs the bar from the old value to the new one, with a feast on every promotion. */
  private climbMeter(from: number, to: number) {
    const box = document.getElementById('meter')!, t0 = performance.now() + 700, ru = this.lang === 'ru';
    let shown = heightOf(from), beep = 0;
    const step = () => {
      if (!box.isConnected) return;
      const now = performance.now(), u = Math.min(1, Math.max(0, (now - t0) / 1300)), v = Math.round(from + (to - from) * (1 - Math.pow(1 - u, 3))), q = rankOf(v), h = heightOf(v);
      box.querySelector('em')!.textContent = String(v);
      box.querySelector<HTMLElement>('.prog i')!.style.width = `${q.p * 100}%`;
      if (u > 0 && u < 1 && to > from && now - beep > 90) { beep = now; sound.play('coin', Math.floor(u * 9)); }
      if (h !== shown) {
        const up = h > shown;
        shown = h;
        box.querySelector('.em')!.innerHTML = badge(v); box.querySelector('b')!.textContent = rankName(v, ru);
        box.querySelector('small')!.innerHTML = `${CUP}<em>${v}</em>${q.step ? ` / ${q.to}` : ''}`;
        box.classList.remove('up', 'down'); void box.offsetWidth; box.classList.add(up ? 'up' : 'down');
        sound.play(up ? 'up' : 'down'); haptic(up ? 'success' : 'error');
        if (up) this.party.mega(rankName(v, ru));
      }
      if (u < 1) requestAnimationFrame(step);
    };
    if (to < from) setTimeout(() => sound.play('down'), 700);
    step();
  }
  private palButton() {
    const b = document.getElementById('pal') as HTMLButtonElement | null;
    if (!b) return;
    b.disabled = this.pal === 'sent' || this.pal === 'both';
    b.classList.toggle('hot', this.pal === 'wants');
    b.textContent = { '': this.t('🤝 Добавить в друзья', '🤝 Add as a friend'), sent: this.t('🤝 Предложение отправлено', '🤝 Offer sent'), wants: this.t('🤝 Хочет дружить! Принять', '🤝 Wants to be friends! Accept'), both: this.t('🤝 Теперь вы друзья', '🤝 You are friends now') }[this.pal];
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
    const emo = EMOS[e], c = this.combo[side], now = performance.now();
    if (!emo || (this.view !== 'end' && !document.getElementById('f0'))) return;
    const kind = emo.id;
    c.n = now - c.at < 1600 ? c.n + 1 : 1; c.at = now;
    const box = document.getElementById('f' + side), r = box?.getBoundingClientRect(), power = Math.min(c.n, 8), panel = this.screen.querySelector('.panel');
    const other = document.getElementById('f' + (1 - side)), q = other?.getBoundingClientRect();
    act(box, emo.me);
    if (emo.foe) act(other, emo.foe);
    const shake = (cls: string) => {
      if (cls === 'squash') { if (kind === 'clap') sound.play('clap', power); haptic('rigid'); }
      panel?.classList.remove('giggle', 'groove', 'quake', 'squash', 'hot', 'spin', 'drowsy');
      if (panel) { void (panel as HTMLElement).offsetWidth; panel.classList.add(cls); }
    };
    this.party.react(kind, r?.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: side ? innerWidth - 60 : 60, y: innerHeight * 0.4 }, c.n, this.lang === 'ru' ? ['ХА', 'ХА-ХА', 'АХАХ', 'ОЙ, НЕ МОГУ'] : ['HA', 'HA-HA', 'LOL', 'I CAN’T'], shake, q?.width ? { x: q.left + q.width / 2, y: q.top + q.height / 2 } : { x: innerWidth / 2, y: innerHeight * 0.4 }, (who, m) => act(who ? other : box, m), (n, v) => sound.play(n, v));
    const voice = EMO_SOUND[kind];
    if (voice) { sound.play(voice, kind === 'clown' ? 1 : power); haptic(kind === 'scream' ? 'heavy' : 'medium'); }
    if (c.n % 5 === 0) {
      const w = this.lang === 'ru' ? ['УГАР!', 'РАЗНОС!', 'ЛЕГЕНДА!', 'ОСТАНОВИСЬ!'] : ['WILD!', 'EPIC!', 'LEGEND!', 'STOP IT!'];
      this.party.mega(w[Math.min(w.length, c.n / 5) - 1]); sound.play('win'); haptic('success');
    }
  }

  /** Climb, open world and duels give a launch in mid-air from the very start; levels only much later. */
  private airHint() { return save.air ? '' : `<div class="teach later" id="air"><i class="hand"></i>${this.t('Тяни ещё раз прямо в полёте', 'Pull again in mid-air')}</div>`; }
  private lesson() { document.getElementById('air')?.classList.toggle('later', this.g.sim.dead || !airLesson(save, this.g.sim.launches)); }

  private hudScreen() {
    const m = this.g.mode, d = m === 'climb' ? this.dared : null, teach = m === 'climb' ? !save.climb && !save.lv.length : m === 'level' && this.g.level === 0 && !save.lv[0], tw = m === 'climb' && this.g.twist >= 0 ? TWISTS[this.g.twist] : null;
    const pull = m !== 'climb' ? this.t('Потяни назад и отпусти', 'Pull back and let go')
      : save.set.inv ? this.t('Потяни вверх и отпусти', 'Pull up and release') : this.t('Потяни вниз и отпусти', 'Pull down and release');
    const aim = m === 'climb' && !d && initData() ? `<small class="aim-note">${this.t('От 1 м — в рейтинг', 'Climb 1 m to enter the rankings')}</small>` : '';
    this.show(`<div class="hud"><button class="btn teal ico" data-a="pause" aria-label="${this.t('Пауза', 'Pause')}">${I.pause}</button>${m === 'level' ? `<button class="btn teal ico" data-a="again" aria-label="${this.t('Заново', 'Restart')}">${I.again}</button>` : ''}<span class="grow"></span><span class="chip" id="h1"></span><span class="chip" id="h2"></span></div>
      ${m === 'climb' ? `<div class="metres" style="top:calc(var(--top) + 66px)"><span id="hm" ${d && this.g.metres > d.m ? 'class="gold"' : ''}>0</span><small>${tw ? this.t('Трасса дня', 'Daily route') + ' · ' + this.t(tw.ru, tw.en) : ''}</small><div class="powers" id="pw"></div></div>` : ''}
      ${m === 'level' ? `<div class="opening"><small>${this.t('Уровень', 'Level')} ${this.g.level + 1}</small><b>${this.t(LEVELS[this.g.level].ru, LEVELS[this.g.level].en)}</b></div><p class="tapnote"></p>` : ''}
      ${teach ? `<div class="teach" id="teach"><i class="hand"></i>${pull}${aim}</div>` : ''}${m === 'level' ? '' : this.airHint()}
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
    if (this.g.mode === 'duel') { this.duelHud(); this.lesson(); return; }
    const g = this.g, s = g.sim, h1 = document.getElementById('h1'), h2 = document.getElementById('h2');
    this.heights(); this.lesson();
    if (!h1 || !h2) return;
    const a = g.mode === 'level' ? `${GEM}${s.gems}/3` : `${GEM}${s.gems}`;
    const b = g.mode === 'level' ? `${I.up}${s.launches}/${parOf(g.level)}` : g.mode === 'free' ? `${CRYSTAL}${save.free.cr.length}` : '';
    if (this.last[0] !== a || !h1.innerHTML) { h1.innerHTML = a; if (s.gems) { h1.classList.remove('bump'); void h1.offsetWidth; h1.classList.add('bump'); } }
    if (this.last[1] !== b || !h2.innerHTML) h2.innerHTML = b;
    h2.style.display = b ? '' : 'none';
    this.last = [a, b];
    if (s.launches > 0) { const t = document.getElementById('teach'); if (t) t.style.opacity = '0'; }
    const skip = document.getElementById('skip')!;
    if (g.mode === 'level' && g.deaths >= 10 && !save.lv[g.level] && g.level < LEVELS.length - 1) { skip.hidden = false; skip.style.display = ''; }
  }
  /** Metres and powers of a climb, launches of a replay. */
  private heights() {
    const g = this.g, m = document.getElementById('hm'), l = document.getElementById('wl');
    if (l) l.innerHTML = `${I.up}${g.sim.launches}`;
    if (m) {
      m.textContent = String(g.metres);
      const w = document.getElementById('pw')!, key = g.powers.map((q) => q.id).join();
      if (w.dataset.k !== key) { w.dataset.k = key; w.innerHTML = g.powers.map((q) => `<span class="${q.id}">${powerSvg(q.id)}<b></b></span>`).join(''); }
      g.powers.forEach((q, i) => { w.children[i].lastElementChild!.textContent = q.id === 'shield' ? (q.left > 1 ? '×2' : '') : String(q.left); });
    }
  }

  /** From the replays back to the level: it goes on if nothing has been watched. */
  private toLevel(i: number) { return () => { if (this.g.mode === 'level' && this.g.level === i) this.pause(); else this.level(i, false); }; }
  private pause() {
    if (this.g.sim.won) return;
    this.g.paused = true; this.hold();
    const m = this.g.mode;
    this.show(`<div class="panel"><h2>${this.t('Пауза', 'Paused')}</h2>${this.holds ? `<p>${this.t(`${this.g.height} м. Можно выйти и продолжить потом с этого места.`, `${this.g.height} m. You can leave and go on from here later.`)}</p>` : ''}<button class="btn blue" data-a="go">${I.play}${this.t('Дальше', 'Resume')}</button>
      ${this.holds ? `<button class="btn" data-a="finish">${I.top}${this.t('Засчитать забег', 'Finish run')}</button>` : ''}
      ${m === 'level' ? `<button class="btn" data-a="again">${I.again}${this.t('Заново', 'Restart')}</button><div class="pair"><button class="btn teal" data-a="passes">${I.play}${this.t('Повторы', 'Replays')}</button><button class="btn teal" data-a="levels">${this.t('Уровни', 'Levels')}</button></div>` : ''}
      ${m === 'free' ? `<button class="btn" data-a="origin">${I.home}${this.t('На стартовый остров', 'Back to the first island')}</button>` : ''}
      <button class="btn teal" data-a="set">${I.gear}${this.t('Настройки', 'Settings')}</button><button class="btn teal" data-a="home">${I.home}${this.t('В меню', 'Main menu')}</button></div>`, 'shade center', {
      passes: () => { const i = this.g.level; this.passes(i, this.toLevel(i)); },
      finish: () => this.climbEnd(this.g.height, this.g.sim.gems),
      go: () => this.resume(), again: () => { this.resume(); this.g.restart(); }, levels: () => { this.leave(); this.levels(); },
      origin: () => { save.free.x = save.free.y = 0; persist(); this.free(); }, set: () => this.settings(() => this.pause()), home: () => { this.leave(); this.menu(); },
    }, () => this.resume());
  }
  private resume() { this.g.paused = false; this.hudScreen(); }
  private leave() { persist(); this.achievements(); }

  private win(gems: number, launches: number, ms: number) {
    const i = this.g.level, par = parOf(i), mask = 1 | (gems >= 3 ? 2 : 0) | (launches <= par ? 4 : 0);
    const { reward, record, full } = finishLevel(i, mask, launches, Math.round(ms)), last = i === LEVELS.length - 1;
    reportVisit(progress());
    this.passing = sendPass(this.g.record());
    if (full) this.pending.push(full);
    const st = (on: number, label: string, k: number) => `<div class="${on ? 'yes' : 'no'}"><img src="${art('star')}" alt="" style="animation-delay:${0.25 + k * 0.2}s">${label}</div>`;
    const draw = () => { this.show(`<div class="panel split"><h2>${last ? this.t('Ты держался до конца!', 'You stuck with it!') : this.t('Прилип!', 'Stuck it!')}</h2>
      <div class="stars">${st(1, this.t('финиш', 'finish'), 0)}${st(mask & 2, `${this.t('капли', 'drops')} ${gems}/3`, 1)}${st(mask & 4, `${this.t('прыжки', 'launches')} ${launches}/${par}`, 2)}</div>
      <div class="facts"><span class="chip">${GEM}+${reward}</span><span class="chip">&nbsp;${(ms / 1000).toFixed(1)} ${this.t('с', 's')}${record ? ` <b class="new">${this.t('рекорд', 'best')}</b>` : ''}</span></div>
      ${last ? '' : `<button class="btn blue big" data-a="next">${this.t('Дальше', 'Next')}${I.next}</button>`}
      <div class="pair"><button class="btn" data-a="again">${I.again}${this.t('Ещё раз', 'Again')}</button><button class="btn teal" data-a="levels">${this.t('Уровни', 'Levels')}</button></div>
      <div class="pair"><button class="btn teal" data-a="passes">${I.play}${this.t('Повторы', 'Replays')}</button><button class="btn teal" data-a="share">${I.send}${this.t('Другу', 'Share')}</button></div></div>`, 'shade center', {
      passes: () => this.passes(i, draw),
      next: () => this.level(i + 1), again: () => this.level(i, false), levels: () => this.levels(),
      share: () => share(this.t(`Прошёл уровень «${LEVELS[i].ru}» в Stick With It, прыжков: ${launches}. Сможешь лучше?`, `I beat “${LEVELS[i].en}” in ${launches} launches in Stick With It. Can you do better?`)),
    }, () => this.levels()); this.view = 'done'; };
    draw();
    [1, mask & 2, mask & 4].forEach((on, k) => { if (on) setTimeout(() => { sound.play('star', k); haptic('light'); }, 330 + k * 200); });
    this.achievements();
  }

  private bankClimb(m: number, gems: number) {
    const best = this.counts && m > save.climb, { paid, full } = earn(gems + Math.floor(m / 10));
    if (best) save.climb = m;
    if (full) this.pending.push(full);
    // A run from yesterday must not wipe today's result.
    if (this.daily && this.day >= save.daily[0]) save.daily = save.daily[0] === this.day ? [this.day, Math.max(save.daily[1], m)] : [this.day, m];
    persist();
    return { best, reward: paid };
  }
  private climbEnd(m: number, gems: number) {
    if (!this.dared) holdRun(this.daily, null);
    const tape = this.g.record(), day = this.daily ? this.day : 0, dare = this.dared, counts = this.counts, up = dare ? m - dare.m : 0, won = up > 0, unit = this.t('м', 'm');
    const { best, reward } = this.bankClimb(m, gems);
    const rival = dare ? `<b>${esc(dare.name)}</b>` : '', race = !dare ? '' : won ? `${rival}: ${dare.m} ${unit}, ${this.t('ты выше на', 'you are higher by')} <b>${up} ${unit}</b>` : up ? `${rival} ${this.t('впереди на', 'is ahead by')} <b>${-up} ${unit}</b>` : this.t('Ничья! Нужен ещё метр', 'A tie! One more metre');
    const send = this.sender(tape, won ? this.t(`Обогнал тебя: ${m} м! Твоя очередь.`, `I beat you: ${m} m! Your turn.`) : this.t(`🧗 Мой забег: ${m} м. Посмотри и обгони меня на той же башне!`, `🧗 My climb: ${m} m. Watch it and beat me on the same tower!`),
      () => (day ? this.t(`Трасса дня в Stick With It: ${m} м. Она у всех одинаковая. Обгонишь?`, `Daily route in Stick With It: ${m} m. Same route for everyone. Beat me?`) : this.t(`Поднялся на ${m} м в Stick With It. Обгонишь?`, `I climbed ${m} m in Stick With It. Beat me?`)));
    if (won || (best && (dare || !initData()))) { sound.play('win'); haptic('success'); }
    const score = closeRun(this.run, m, day, tape);
    this.closing = score;
    if (!dare && m > 0) {
      const story = best ? { top: day ? this.t('Трасса дня', 'Daily route') : this.t('Новый рекорд', 'New best'), big: `${m} ${unit}`, ask: this.t('Обгонишь?', 'Beat me?'), caption: this.t('Обгонишь? 🧗', 'Beat me? 🧗') } : undefined;
      const r: Result = { day, best: day && day === save.daily[0] ? save.daily[1] : save.climb, board: null, pending: true, last: { m, reward, send, story } };
      this.result = r;
      void this.updateStanding(r, score, true);
      this.menu(true, true);
      this.achievements();
      return;
    }
    if (dare) this.settle(dare, m);
    this.show(`<div class="panel split run ${dare ? 'dared' : ''}"><h2>${won ? `<span class="new">${this.t('Побил!', 'Beaten!')}</span>` : best ? `<span class="new">${this.t('Новый рекорд!', 'New best!')}</span>` : this.t('Чвак.', 'Splat.')}</h2><div class="huge">${m} ${this.t('м', 'm')}</div>
      <div class="facts"><span class="chip">${GEM}+${reward}</span>${counts ? `<span class="chip">&nbsp;${this.t('рекорд', 'best')} ${save.climb} ${this.t('м', 'm')}</span>` : ''}<button class="chip go" id="rank" data-a="top" hidden></button></div>
      ${this.jar()}
      ${race ? `<p class="aim">${race}</p>` : ''}${counts ? '' : `<p class="note">${this.t('Забег по вызову не идёт в рекорды', 'Challenge runs do not count for records')}</p>`}
      ${!dare ? `<p class="aim">${this.t('Поднимись на 1 м, чтобы попасть в рейтинг', 'Climb 1 m to enter the rankings')}</p>` : ''}
      <button class="btn blue big" data-a="again">${I.again}${this.t('Ещё раз', 'Again')}</button>
      <div class="pair"><button class="btn" data-a="share">${I.send}${won ? this.t('Вызов в ответ', 'Challenge back') : this.t('Вызов другу', 'Challenge')}</button><button class="btn teal" data-a="home">${I.home}${this.t('В меню', 'Menu')}</button></div></div>`, 'shade center', {
      top: () => this.board(this.daily ? 'day' : 'climb'), again: () => { if (dare) this.race(dare); else this.climb(this.daily); }, home: () => this.menu(),
      share: () => void send(),
    }, () => this.menu());
    this.view = 'done';
    const chip = document.getElementById('rank')!;
    void score.then(v => {
      if (!v?.me || !chip.isConnected) return;
      chip.innerHTML = `${I.top}${v.me.n} ${this.t('место сегодня', 'today')}`;
      chip.hidden = false;
    });
    this.achievements();
  }
}
