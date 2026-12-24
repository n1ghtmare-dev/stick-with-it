/** Short scenes with blobs as actors: the rival runs away from the fight, a friend brings a present. */
import { sound } from '../audio/audio.ts';
import { TAU } from '../core/math.ts';
import { art } from '../core/pack.ts';
import { haptic } from '../platform/telegram.ts';
import { act } from './face.ts';
import { any, calm, rnd } from './party.ts';
import type { Party } from './party.ts';

const CONFETTI = ['#ff5d7a', '#ffd257', '#5ce1ff', '#9bf06b', '#ff7bf2', '#ffffff'];

class Show {
  protected root: HTMLElement; protected g: Party;
  private timers = new Set<number>();
  constructor(root: HTMLElement, party: Party) { this.root = root; this.g = party; party.resize(); }
  stop() { for (const t of this.timers) clearTimeout(t); this.timers.clear(); }
  protected later(ms: number, f: () => void) { const t = window.setTimeout(() => { this.timers.delete(t); f(); this.g.wake(); }, ms); this.timers.add(t); }
  protected $(q: string) { return this.root.querySelector<HTMLElement>(q)!; }
  protected at(q: string) { const r = this.$(q).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, bottom: r.bottom }; }
  protected jolt() { this.root.classList.remove('jolt'); void this.root.offsetWidth; this.root.classList.add('jolt'); }
  protected dust(x: number, y: number, n: number, power = 1) {
    for (let i = 0; i < (calm ? Math.ceil(n / 3) : n); i++) this.g.add(this.g.glow('#cfe3e8'), x + rnd(-8, 8), y - 6, { vx: rnd(-240, 240) * power, vy: -rnd(10, 110) * power, s0: 14, s1: rnd(24, 58), s2: 74, T: rnd(0.35, 0.75) });
  }
  protected confetti(x: number, y: number, n: number) {
    for (let i = 0; i < (calm ? Math.ceil(n / 3) : n); i++) this.g.add(this.g.scrap(any(CONFETTI)), x, y, { vx: rnd(-420, 420), vy: -rnd(320, 1000), g: 980, vr: rnd(-14, 14), s0: 14, s1: rnd(14, 28), s2: 12, T: rnd(1.4, 2.4) });
  }
  protected ring(x: number, y: number, color: string, size: number) { this.g.add(this.g.wave(color), x, y, { fade: true, s0: 50, s1: size, s2: size * 1.6, T: 0.6, add: true }); }
  /** A row of hops from the current place shifted by `from` px to the shift `to`. */
  protected hop(q: string, from: number, to: number, ms: number, hops: number) {
    const up = this.at(q).h * 0.34, k: Keyframe[] = [];
    for (let i = 0; i <= hops * 2; i++) { const u = i / (hops * 2), air = i % 2; k.push({ transform: `translate(${from + (to - from) * u}px, ${air ? -up : 0}px) rotate(${Math.sign(to - from) * (air ? 7 : -2)}deg) scale(${air ? 0.94 : 1.1}, ${air ? 1.08 : 0.88})`, easing: air ? 'ease-in' : 'ease-out' }); }
    k.push({ transform: `translate(${to}px, 0)` });
    return this.$(q).animate(k, { duration: ms, fill: 'forwards' });
  }
}

/* ───────────── the rival is gone ───────────── */

/** `lost`: the connection has died, so nobody runs anywhere, the rival just fades like an old TV. */
export const exitHtml = (his: string, mine: string, ru: boolean, lost: boolean) => `<div class="exit ${lost ? 'lost' : ''}" data-a="skip">
  <div class="halo"></div><div class="floor"></div>
  ${lost ? '' : `<div class="door"><i></i><b></b><u>${ru ? 'ВЫХОД' : 'EXIT'}</u></div>`}
  <div class="act him">${his}</div><div class="act you">${mine}</div>
  <h2><small></small><b>${ru ? 'Соперник' : 'Your rival'}</b><b>${ru ? 'покинул бой' : 'has left'}</b></h2>
  <p>${ru ? 'Победа твоя!' : 'The win is yours!'}</p></div>`;

export class ExitShow extends Show {
  private done: () => void; private born = performance.now();
  constructor(root: HTMLElement, party: Party, lost: boolean, done: () => void) {
    super(root, party);
    this.done = done;
    const gone = lost ? this.fade() : this.run();
    this.later(gone, () => { this.root.classList.add('told'); sound.play('boom'); haptic('heavy'); });
    this.later(gone + 700, () => this.triumph());
    this.later(gone + 2900, () => this.end());
  }
  /** A tap takes the player straight to the result. */
  tap() { if (performance.now() - this.born > 500) this.end(); }
  private end() { this.stop(); this.done(); }

  private run(): number {
    const g = this.g, him = this.at('.him'), door = this.at('.door'), face = this.$('.him');
    act(face, 'scream');
    sound.play('punch'); haptic('rigid');
    g.add(g.emoji('❗'), him.x + him.w * 0.34, him.y - him.h * 0.72, { s0: 20, s1: him.w * 0.55, s2: him.w * 0.4, vy: -14, T: 0.75 });
    this.later(620, () => {
      sound.play('cluck'); haptic('light');
      this.hop('.him', 0, door.x - him.x, 940, 4);
      for (let i = 0; i < 9; i++) this.later(i * 100, () => {
        const p = this.at('.him'), sweat = i % 2 === 0;
        this.dust(p.x - p.w * 0.25, him.bottom, 4, 0.6);
        if (sweat) { g.add(g.emoji('💦'), p.x - p.w * 0.3, p.y - p.h * 0.3, { vx: -rnd(120, 260), vy: -rnd(80, 220), g: 700, s1: rnd(24, 38), s2: 14, T: 0.6 }); sound.play('bounce'); }
      });
    });
    this.later(1540, () => { const x = door.x - him.x; face.animate([{ transform: `translate(${x}px, 0)` }, { transform: `translate(${x}px, -8px) scale(.35)`, opacity: 0 }], { duration: 230, fill: 'forwards', easing: 'ease-in' }); sound.play('air'); });
    this.later(1740, () => this.root.classList.add('shut'));
    this.later(1880, () => {
      sound.play('thud'); haptic('heavy'); this.jolt();
      this.dust(door.x, door.bottom, 22, 1.2);
      // Left behind in a hurry.
      g.add(g.emoji('🏳️'), door.x - door.w * 0.3, door.y, { vx: -rnd(130, 210), vy: -430, g: 1300, vr: -7, s0: 30, s1: 58, s2: 50, T: 2.4, bounce: false });
      for (let i = 0; i < 7; i++) g.add(g.scrap(any(['#ffd257', '#8a5a34', '#c98a52'])), door.x + rnd(-0.4, 0.4) * door.w, door.y - door.h * 0.5, { vx: rnd(-220, 160), vy: -rnd(60, 300), g: 1100, vr: rnd(-9, 9), s1: rnd(12, 22), s2: 10, T: 0.9 });
    });
    return 2120;
  }

  private fade(): number {
    const g = this.g, him = this.at('.him'), face = this.$('.him');
    g.add(g.emoji('📡'), him.x, him.y - him.h * 0.95, { s0: 20, s1: him.w * 0.55, s2: him.w * 0.3, wobble: calm ? 0 : 2, T: 1.5 });
    this.later(260, () => { face.classList.add('glitch'); sound.play('crack'); haptic('light'); });
    this.later(760, () => { sound.play('crack'); haptic('light'); });
    this.later(1300, () => {
      face.classList.remove('glitch');
      face.animate([{ transform: 'none', filter: 'none' }, { transform: 'scale(1.5, .025)', filter: 'brightness(4)', offset: 0.5 }, { transform: 'scale(0, .01)', filter: 'brightness(6)', opacity: 0 }], { duration: 420, fill: 'forwards', easing: 'ease-in' });
      sound.play('down'); haptic('rigid');
    });
    this.later(1640, () => { g.add(g.glow('#dff6ff'), him.x, him.y, { s0: 30, s1: him.w * 1.5, s2: 10, T: 0.35, add: true }); });
    return 1900;
  }

  private triumph() {
    const g = this.g, w = innerWidth;
    this.root.classList.add('won');
    this.hop('.you', -w * 0.75, 0, 620, 3);
    this.later(620, () => {
      const p = { ...this.at('.you'), x: w / 2 };
      act(this.$('.you'), 'cool');
      sound.play('win'); haptic('success');
      this.ring(p.x, p.y, '#ffd257', g.w * 1.1); this.dust(p.x, p.bottom, 10);
      this.confetti(p.x, p.y, 60);
      for (let i = 0; i < (calm ? 4 : 12); i++) this.later(i * 70, () => g.add(g.emoji(any(['✨', '⭐', '👑'])), rnd(g.w * 0.08, g.w * 0.92), rnd(g.h * 0.36, g.h * 0.66), { s1: rnd(24, 46), vr: rnd(-3, 3), T: rnd(0.6, 1) }));
    });
  }
}

/* ───────────── a present for a friend ───────────── */

export interface GiftInfo { mine: string; his: string; wallet: string; /** Drops in the present and in the wallet before it. */ drops: number; had: number; /** Picture of a chest or of a thing. */ prize: string }
export const giftHtml = (i: GiftInfo) => `<div class="gift ${i.his ? '' : 'solo'}"><div class="bar">${i.wallet}</div><div class="halo"></div><div class="floor"></div>
  <h2><small></small><b></b></h2>
  ${i.his ? `<div class="act you">${i.mine}</div><div class="act him">${i.his}</div>` : `<div class="act you">${i.mine}</div>`}
  <div class="load">${i.prize}</div>${i.drops ? `<div class="sum"><img src="${art('gem')}" alt=""><b></b></div>` : ''}<div class="acts"></div></div>`;

export class GiftShow extends Show {
  private info: GiftInfo; private done: () => void;
  constructor(root: HTMLElement, party: Party, info: GiftInfo, done: () => void) {
    super(root, party);
    this.info = info; this.done = done;
    party.pic('gem');
    sound.play('ignite');
    if (!info.his) {
      if (info.drops) { this.later(200, () => this.root.classList.add('told')); this.later(420, () => this.pour()); }
      this.later(info.drops ? 1700 : 350, () => this.load());
      return;
    }
    // The friend hurries in, the two bump into each other, and drops fly.
    const w = innerWidth;
    this.hop('.him', w * 0.75, 0, 820, 4);
    for (let i = 0; i < 4; i++) this.later(200 + i * 205, () => { const p = this.at('.him'); this.dust(p.x, this.at('.you').bottom, 5, 0.6); sound.play('bounce'); haptic('light'); });
    this.later(900, () => {
      for (const [q, d] of [['.you', 1], ['.him', -1]] as const) this.$(q).animate([{ transform: 'none' }, { transform: `translateX(${-d * 16}px) scale(1.08, .92)`, offset: 0.35 }, { transform: `translate(${d * 34}px, -26px) rotate(${d * 9}deg) scale(.95, 1.08)`, offset: 0.62, easing: 'ease-out' }, { transform: 'none' }], { duration: 640 });
    });
    this.later(1300, () => this.five());
    this.later(info.drops ? 1560 : 1900, () => (info.drops ? this.pour() : this.load()));
    if (info.drops) this.later(2750, () => this.load());
  }

  /** High five. */
  private five() {
    const g = this.g, a = this.at('.you'), b = this.at('.him'), x = (a.x + b.x) / 2, y = a.y - a.h * 0.2;
    sound.play('clap', 5); haptic('heavy');
    act(this.$('.you'), 'laugh'); act(this.$('.him'), 'laugh');
    this.root.classList.add('told');
    this.ring(x, y, '#ffffff', g.w * 0.8); this.ring(x, y, '#ff7bf2', g.w * 1.2);
    g.add(g.rays(), x, y, { s0: 60, s1: g.big() * 1.3, s2: g.big() * 1.5, vr: 0.8, T: 1.5 });
    for (let i = 0; i < (calm ? 8 : 22); i++) { const k = rnd(0, TAU), v = rnd(160, 520); g.add(g.emoji(any(['💖', '✨', '⭐'])), x, y, { vx: Math.cos(k) * v, vy: Math.sin(k) * v - 120, g: 480, vr: rnd(-6, 6), s0: 10, s1: rnd(22, 44), s2: 8, T: rnd(0.7, 1.3) }); }
  }

  /** Drops rush out from between the friends, or from the winner, and fly into the wallet. */
  private pour() {
    const g = this.g, a = this.at('.you'), b = this.info.his ? this.at('.him') : a, x = (a.x + b.x) / 2, y = a.y - a.h * 0.2, chip = this.at('.chip'), home = { x: chip.x - chip.w / 2 + 20, y: chip.y }, n = 28;
    this.root.classList.add('paid');
    for (let i = 0; i < n; i++) this.later(i * 26, () => { const T = rnd(1, 1.4); g.add(g.pic('gem'), x + rnd(-20, 20), y, { vx: rnd(-330, 330), vy: -rnd(300, 760), g: 1100, vr: rnd(-5, 5), s0: 18, s1: rnd(34, 48), s2: 20, T, home }); this.later(T * 860, () => { sound.play('coin', i); if (i % 3 === 0) haptic('light'); }); });
    const out = this.$('.sum b'), wallet = this.$('.chip b'), t0 = performance.now() + 250, { drops, had } = this.info;
    const step = () => {
      const u = Math.min(1, Math.max(0, (performance.now() - t0) / 1200)), v = Math.round(drops * (1 - Math.pow(1 - u, 3)));
      out.textContent = `+${v}`; wallet.textContent = String(had + v);
      if (u < 1 && out.isConnected) requestAnimationFrame(step);
    };
    step();
  }

  /** The chest or the thing lands between them. */
  private load() {
    this.root.classList.add('told', 'loaded');
    sound.play('air');
    this.later(420, () => {
      const p = this.at('.load'), g = this.g;
      sound.play('thud'); haptic('heavy'); this.jolt();
      this.dust(p.x, p.bottom, 16, 1.1);
      this.ring(p.x, p.y, '#ffd257', g.w); this.confetti(p.x, p.y, 44);
      act(this.$('.you'), 'clap'); if (this.info.his) act(this.$('.him'), 'clap');
      if (!this.info.drops) { sound.play('reveal', 3); haptic('success'); }
    });
    this.later(800, () => { this.root.classList.add('done'); this.done(); });
  }
}
