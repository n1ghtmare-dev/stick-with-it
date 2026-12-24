/** Opening a chest: it falls from the sky, the player knocks three times, the glow betrays what is inside, then everything bursts out. */
import { sound } from '../audio/audio.ts';
import { TAU } from '../core/math.ts';
import { art } from '../core/pack.ts';
import { BOXES, RARITY } from '../game/goods.ts';
import type { Loot } from '../game/goods.ts';
import { haptic } from '../platform/telegram.ts';
import { any, calm, rnd } from './party.ts';
import type { Party } from './party.ts';

export interface ChestText { tap: string; name: string; rarity: string; /** Why this very thing is a feast; empty for the rest. */ cheer: string; /** Picture of the thing, as HTML. */ pic: string }
const KNOCKS = 3;
/** Glow before the truth comes out, by kind of chest. */
const AURA = ['#ffb84a', '#58c8ff', '#ff6be8'];

export class ChestShow {
  private root: HTMLElement; private party: Party; private kind: number; private loot: Loot; private text: ChestText; private done: () => void;
  private knocks = 0; private open = false; private ready = false;
  private timers = new Set<number>();

  /** `root` is the screen that already holds the markup of `chestHtml`. */
  constructor(root: HTMLElement, party: Party, kind: number, loot: Loot, text: ChestText, done: () => void) {
    this.root = root; this.party = party; this.kind = kind; this.loot = loot; this.text = text; this.done = done;
    party.resize();
    // Decoded in advance, so the very first burst already throws real drops.
    party.pic('gem');
    this.glow(AURA[kind], 0.4);
    sound.play('ignite');
    this.later(430, () => this.land());
  }
  private later(ms: number, f: () => void) { const t = window.setTimeout(() => { this.timers.delete(t); f(); }, ms); this.timers.add(t); }
  stop() { for (const t of this.timers) clearTimeout(t); this.timers.clear(); }
  private $(q: string) { return this.root.querySelector<HTMLElement>(q)!; }
  private centre() { const r = this.$('.box').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.55, w: r.width, bottom: r.bottom }; }
  private glow(color: string, power: number) { this.root.style.setProperty('--glow', color); this.root.style.setProperty('--power', String(power)); }
  private anim(el: HTMLElement, cls: string) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }

  private land() {
    const c = this.centre(), g = this.party;
    sound.play('thud'); haptic('heavy');
    this.anim(this.root, 'jolt');
    for (let i = 0; i < 18; i++) { const l = i % 2 ? 1 : -1; g.add(g.glow('#cfe3e8'), c.x + l * c.w * 0.36, c.bottom - 8, { vx: l * rnd(60, 380), vy: -rnd(10, 120), s0: 20, s1: rnd(30, 74), s2: 90, T: rnd(0.4, 0.8) }); }
    g.wake();
    this.ready = true;
    this.$('.hint').textContent = this.text.tap;
    this.$('.box').classList.add('idle');
    this.sparkle();
  }
  /** Lazy sparks while the chest waits. */
  private sparkle() {
    if (this.open) return;
    const c = this.centre(), g = this.party, a = rnd(0, TAU), r = c.w * rnd(0.5, 0.75), col = getComputedStyle(this.root).getPropertyValue('--glow') || '#ffd257';
    g.add(g.glow(col), c.x + Math.cos(a) * r, c.y + Math.sin(a) * r * 0.8, { vx: -Math.cos(a) * 30, vy: -rnd(30, 90), s1: rnd(10, 24), T: rnd(0.7, 1.2), add: true });
    g.wake();
    this.later((calm ? 260 : 90) / (1 + this.knocks), () => this.sparkle());
  }

  /** A tap anywhere on the screen. */
  tap() {
    if (!this.ready || this.open) return;
    const k = ++this.knocks, c = this.centre(), g = this.party, rare = this.loot.item?.rarity ?? 0, best = !!this.loot.item && rare > this.kind;
    // The glow climbs through the rarities up to the real one: hope grows with every knock.
    const steps = this.loot.item ? Array.from({ length: rare + 1 }, (_, i) => i) : [0], now = steps[Math.min(steps.length - 1, Math.floor(((k - 1) / (KNOCKS - 1)) * steps.length))], color = k === 1 || !this.loot.item ? AURA[this.kind] : RARITY[now].c;
    this.glow(color, 0.45 + k * 0.2);
    const box = this.$('.box');
    box.classList.remove('idle');
    this.anim(box, 'knock'); this.root.dataset.k = String(k);
    sound.play('knock', k - 1); haptic(k === KNOCKS ? 'heavy' : 'rigid');
    g.add(g.wave(color), c.x, c.y, { fade: true, s0: c.w * 0.6, s1: c.w * (1.5 + k * 0.2), s2: c.w * 2.2, T: 0.45, add: true });
    for (let i = 0; i < 12 + k * 8; i++) { const a = rnd(-Math.PI, 0); g.add(i % 3 ? g.glow(color) : g.scrap(any(['#ffd257', '#ffffff', color])), c.x + rnd(-0.4, 0.4) * c.w, c.y - 14, { vx: Math.cos(a) * rnd(90, 420), vy: Math.sin(a) * rnd(180, 620), g: 1100, vr: rnd(-12, 12), s0: 8, s1: rnd(12, 28), s2: 6, T: rnd(0.5, 1), add: i % 3 > 0 }); }
    g.wake();
    if (k < KNOCKS) { this.later(300, () => { if (this.knocks === k) box.classList.add('idle'); }); return; }
    this.ready = false; this.open = true;
    this.$('.hint').textContent = '';
    this.later(260, () => this.charge(color, best));
  }

  private charge(color: string, best: boolean) {
    const c = this.centre(), g = this.party, box = this.$('.box'), rare = this.loot.item?.rarity ?? 0, T = best || rare === 3 ? 1250 : 820;
    this.anim(box, 'charge'); this.root.classList.add('dim');
    sound.play('charge', rare);
    // Light is sucked into the lock.
    for (let i = 0; i < (calm ? 20 : 64); i++) this.later(i * (T / 80), () => { const a = rnd(0, TAU), r = rnd(0.7, 1.3) * Math.max(g.w, g.h) * 0.5; g.add(g.glow(i % 3 ? color : '#ffffff'), c.x + Math.cos(a) * r, c.y + Math.sin(a) * r, { home: { x: c.x, y: c.y }, vx: -Math.cos(a) * r * 1.1, vy: -Math.sin(a) * r * 1.1, s0: 10, s1: rnd(16, 38), s2: 6, T: 0.75, add: true }); g.wake(); });
    for (let i = 0; i < 6; i++) this.later(i * (T / 6), () => haptic(i > 3 ? 'heavy' : i > 1 ? 'medium' : 'light'));
    // Better than this chest promises: the glow jumps to the true colour in the last moment.
    if (this.loot.item) this.later(T * 0.62, () => { this.glow(RARITY[rare].c, 1.25); if (best) { sound.play('crystal'); haptic('success'); this.anim(this.root, 'jolt'); g.add(g.wave(RARITY[rare].c), c.x, c.y, { fade: true, s0: 60, s1: g.w * 1.3, s2: g.w * 1.8, T: 0.5, add: true }); } });
    this.later(T, () => this.burst());
  }

  private burst() {
    const c = this.centre(), g = this.party, it = this.loot.item, rare = it?.rarity ?? 0, color = it ? RARITY[rare].c : AURA[this.kind], box = this.$('.box'), chip = this.root.querySelector('.chip')?.getBoundingClientRect(), home = chip ? { x: chip.left + 20, y: chip.top + chip.height / 2 } : { x: 40, y: 40 };
    box.classList.remove('charge'); this.root.classList.add('opened');
    this.glow(color, 1);
    sound.play('boom'); haptic('heavy'); this.anim(this.root, 'jolt');
    g.layer(0.5, (q, t, w, h) => { q.globalAlpha = (1 - t) * (calm ? 0.35 : 0.9); q.fillStyle = '#fffbe8'; q.fillRect(0, 0, w, h); });
    for (const [at, col] of [[0, '#ffffff'], [110, color]] as const) this.later(at, () => { g.add(g.wave(col), c.x, c.y, { fade: true, s0: 60, s1: g.w * 1.4, s2: g.w * 2.4, T: 0.8, add: true }); g.wake(); });
    const conf = ['#ff5d7a', '#ffd257', '#5ce1ff', '#9bf06b', color];
    for (let i = 0; i < (calm ? 16 : 34 + rare * 18); i++) g.add(g.scrap(any(conf)), c.x, c.y - 20, { vx: rnd(-460, 460), vy: -rnd(380, 1180), g: 980, vr: rnd(-14, 14), s0: 14, s1: rnd(14, 28), s2: 12, T: rnd(1.5, 2.6) });
    // Drops fountain out, hang for a moment and fly into the wallet, each with a note of its own.
    const n = Math.min(30, 8 + Math.round(this.loot.drops / 12));
    for (let i = 0; i < n; i++) this.later(i * 22, () => { const T = rnd(1.05, 1.45); g.add(g.pic('gem'), c.x + rnd(-24, 24), c.y - 20, { vx: rnd(-330, 330), vy: -rnd(380, 820), g: 1150, vr: rnd(-5, 5), s0: 20, s1: rnd(34, 48), s2: 20, T, home }); g.wake(); this.later(T * 860, () => { sound.play('coin', i); if (i % 3 === 0) haptic('light'); }); });
    g.wake();
    this.count(this.loot.drops);
    if (it) this.later(620, () => this.reveal(rare)); else this.later(1500, () => this.finish());
  }
  /** The sum runs up in the wallet and next to the chest. */
  private count(sum: number) {
    const out = this.$('.sum b'), wallet = this.root.querySelector<HTMLElement>('.chip b'), from = Number(wallet?.dataset.from ?? 0), t0 = performance.now() + 250;
    this.root.classList.add('paid');
    const step = () => {
      const u = Math.min(1, Math.max(0, (performance.now() - t0) / 1100)), v = Math.round(sum * (1 - Math.pow(1 - u, 3)));
      out.textContent = `+${v}`; if (wallet) wallet.textContent = String(from + v);
      if (u < 1 && out.isConnected) requestAnimationFrame(step);
    };
    step();
  }

  private reveal(rare: number) {
    const g = this.party, card = this.$('.prize');
    card.innerHTML = `<div class="flip"><div class="back">?</div><div class="front"><div class="shine"></div><div class="thing">${this.text.pic}</div></div></div>${this.text.cheer ? '<em></em>' : ''}<strong></strong><small></small>`;
    card.querySelector('strong')!.textContent = this.text.name; card.querySelector('small')!.textContent = this.text.rarity;
    if (this.text.cheer) card.querySelector('em')!.textContent = this.text.cheer;
    this.root.classList.add('shown', `r${rare}`);
    sound.play('air');
    // The card spins up as a riddle; legends take a breath before they show themselves.
    this.later(rare === 3 ? 1150 : rare === 2 ? 800 : 560, () => {
      card.classList.add('turned');
      const f = card.querySelector<HTMLElement>('.flip')!, at = { x: card.offsetLeft + card.offsetWidth / 2, y: card.offsetTop + f.offsetHeight / 2 }, col = RARITY[rare].c;
      sound.play('reveal', rare); haptic('success'); this.anim(this.root, 'jolt');
      g.add(g.rays([col, '#ffffff']), at.x, at.y, { s0: 60, s1: g.big() * (1.1 + rare * 0.25), s2: g.big() * (1.3 + rare * 0.3), vr: 0.7, T: 2 + rare * 0.6 });
      for (let i = 0; i < (calm ? 10 : 22 + rare * 14); i++) { const a = rnd(0, TAU), v = rnd(180, 560 + rare * 90); g.add(i % 4 ? g.glow(col) : g.emoji(any(['✨', '⭐'])), at.x, at.y, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 260, vr: rnd(-6, 6), s0: 10, s1: rnd(20, 46), s2: 6, T: rnd(0.7, 1.5), add: i % 4 > 0 }); }
      if (rare === 3) for (let k = 0; k < 4; k++) this.later(300 + k * 260, () => { const x = rnd(g.w * 0.12, g.w * 0.88), y = rnd(g.h * 0.08, g.h * 0.4); for (let i = 0; i < 18; i++) { const a = (i / 18) * TAU; g.add(g.glow(any([col, '#ff7bf2', '#ffffff'])), x, y, { vx: Math.cos(a) * 280, vy: Math.sin(a) * 280, g: 240, s0: 10, s1: 26, s2: 4, T: 1, add: true }); } g.wake(); sound.play('clap', 3); haptic('medium'); });
      g.wake();
      this.later(700, () => this.finish());
    });
  }
  private finish() { this.root.classList.add('done'); this.done(); }
}

/** `luck` is the line that shows up at the very end; its place is always kept, so nothing gives the prize away. */
export const chestHtml = (kind: number, wallet: string, luck: string) => `<div class="bar">${wallet}</div><div class="halo"></div>
  <div class="prize"></div>
  <div class="box"><img class="shut" src="${art(BOXES[kind].art)}" alt=""><img class="wide" src="${art(BOXES[kind].art + '_open')}" alt=""><i class="lock"></i></div>
  <div class="sum"><img src="${art('gem')}" alt=""><b></b></div><div class="luck">${luck}</div><p class="hint"></p><div class="acts"></div>`;
