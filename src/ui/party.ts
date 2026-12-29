/**
 * Full-screen fun on top of the interface: the burning rematch frame and the reactions.
 * One transparent canvas that exists only while something moves.
 */
import { TAU, clamp, lerp } from '../core/math.ts';
import { art } from '../core/pack.ts';
import type { EmoId } from './emotes.ts';
import { SCENES } from './scenes.ts';
import type { Stage } from './scenes.ts';

interface Bit {
  img: HTMLCanvasElement; x: number; y: number; vx: number; vy: number; g: number; rot: number; vr: number;
  /** Size over life: from → peak → to. */
  s0: number; s1: number; s2: number; t: number; T: number; bounce: boolean; add: boolean; wobble: number;
  /** Sideways swing in px, and a point the bit is drawn to in its second half. */
  sway: number; /** Melts evenly instead of vanishing at the end. */ fade: boolean; home: { x: number; y: number } | null;
}
/** Something painted over (or under) everything for a while: water, frost, darkness. */
interface Layer { t: number; T: number; draw: (g: CanvasRenderingContext2D, t: number, w: number, h: number) => void }
export const rnd = (a: number, b: number) => a + Math.random() * (b - a), any = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const MAX = 380;
export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

export class Party {
  readonly canvas = document.createElement('canvas');
  /** Steady glow under the flames; the canvas alone would leave gaps. */
  readonly frame = document.createElement('div');
  private g = this.canvas.getContext('2d')!;
  private bits: Bit[] = [];
  private layers: Layer[] = [];
  private cache = new Map<string, HTMLCanvasElement>();
  private timers = new Set<number>();
  private raf = 0; private last = 0; private spawn = 0;
  w = 0; h = 0;
  /** Frame fire: current and wanted strength, plus a short flare from the fire reaction. */
  private heat = 0; private want = 0; private flare = 0;
  /** Elements that throw sparks while the frame burns. */
  private torches: (() => Element | null)[] = [];

  constructor() { this.canvas.id = 'party'; this.frame.id = 'blaze'; }

  /* ───────────── sprites ───────────── */

  private sprite(key: string, size: number, draw: (g: CanvasRenderingContext2D, s: number) => void) {
    let c = this.cache.get(key);
    if (!c) { c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d')!; g.translate(size / 2, size / 2); draw(g, size); this.cache.set(key, c); }
    return c;
  }
  /** A packed picture; empty until the browser has decoded it. */
  pic(name: string) {
    let i = this.pics.get(name);
    if (!i) { i = new Image(); i.src = art(name); this.pics.set(name, i); }
    if (!i.complete || !i.naturalWidth) return this.glow('#ffd257');
    const k = 116 / Math.max(i.naturalWidth, i.naturalHeight), w = i.naturalWidth * k, h = i.naturalHeight * k;
    return this.sprite('pic' + name, 128, (g) => g.drawImage(i, -w / 2, -h / 2, w, h));
  }
  private pics = new Map<string, HTMLImageElement>();
  emoji(e: string) { return this.sprite(e, 176, (g) => { g.font = '132px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(e, 0, 8); }); }
  word(w: string, color: string) {
    return this.sprite(w + color, 420, (g) => {
      g.font = '700 110px "Balsamiq Sans", sans-serif';
      const k = Math.min(1, 380 / g.measureText(w).width);
      g.scale(k, k); g.rotate(-0.07); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      g.lineWidth = 22; g.strokeStyle = '#0b1c26'; g.strokeText(w, 0, 0); g.fillStyle = color; g.fillText(w, 0, 0);
    });
  }
  glow(color: string) {
    return this.sprite('glow' + color, 128, (g) => { const r = g.createRadialGradient(0, 0, 0, 0, 0, 64); r.addColorStop(0, color); r.addColorStop(0.35, color + '88'); r.addColorStop(1, color + '00'); g.fillStyle = r; g.fillRect(-64, -64, 128, 128); });
  }
  /** A flame tongue: a stack of shrinking soft discs, yellow at the root and red at the tip. */
  private tongue(kind: number) {
    return this.sprite('tongue' + kind, 200, (g) => {
      const c = [['#ffc64a', '#ff9a2e', '#ff4a1f', '#c22412'], ['#ffab2e', '#ff7a1f', '#e8351a', '#98160e'], ['#ffd257', '#ff8a1f', '#f0401f', '#b01e10']][kind];
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 22; i++) {
        const u = i / 21, r = 50 * Math.pow(1 - u, 0.75) + 5, x = Math.sin(u * 4 + kind * 2) * 15 * u, y = 48 - u * 132, col = c[Math.min(3, Math.floor(u * 4))], q = g.createRadialGradient(x, y, 0, x, y, r);
        q.addColorStop(0, col + '3a'); q.addColorStop(0.6, col + '1a'); q.addColorStop(1, col + '00');
        g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2);
      }
    });
  }
  rays(colors = ['#ffd257', '#ff4f93', '#2fbcff', '#8dfca0']) {
    return this.sprite('rays' + colors.join(), 512, (g) => {
      for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU; g.fillStyle = colors[i % colors.length]; g.globalAlpha = 0.5; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 250, a, a + TAU / 32); g.fill(); }
      g.globalAlpha = 1; g.globalCompositeOperation = 'destination-in';
      const r = g.createRadialGradient(0, 0, 20, 0, 0, 250); r.addColorStop(0, '#fff'); r.addColorStop(1, '#fff0'); g.fillStyle = r; g.fillRect(-256, -256, 512, 512);
    });
  }
  /** Soft ring for shock waves. */
  wave(color: string) { return this.sprite('wave' + color, 256, (g) => { g.strokeStyle = color; for (const [w, a, r] of [[4, 0.9, 118], [12, 0.4, 114], [26, 0.18, 106]]) { g.lineWidth = w; g.globalAlpha = a; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke(); } }); }
  /** An uneven blot with drops around it. */
  blot(color: string, k: number) {
    return this.sprite('blot' + color + k, 220, (g) => {
      g.fillStyle = color; g.beginPath();
      for (let i = 0; i <= 40; i++) { const a = (i / 40) * TAU, r = 58 + 16 * Math.sin(a * 5 + k) + 13 * Math.sin(a * 3 + k * 2.3) + 7 * Math.sin(a * 9 + k); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      g.fill();
      for (let i = 0; i < 7; i++) { const a = i * 0.9 + k, r = 88 + ((i * 13 + k * 7) % 16); g.beginPath(); g.arc(Math.cos(a) * r, Math.sin(a) * r, 3 + ((i * 5 + k) % 6), 0, TAU); g.fill(); }
      g.globalAlpha = 0.35; g.fillStyle = '#fff'; g.beginPath(); g.ellipse(-20, -28, 17, 8, -0.6, 0, TAU); g.fill();
    });
  }
  /** A block of ice: not every phone has such an emoji. */
  ice() {
    return this.sprite('ice', 200, (g) => {
      const q = g.createLinearGradient(-80, -80, 80, 80); q.addColorStop(0, 'rgba(236, 252, 255, .85)'); q.addColorStop(0.5, 'rgba(140, 214, 255, .5)'); q.addColorStop(1, 'rgba(70, 160, 240, .75)');
      g.fillStyle = q; g.strokeStyle = '#e9fbff'; g.lineWidth = 7; g.beginPath(); g.roundRect(-84, -84, 168, 168, 26); g.fill(); g.stroke();
      g.strokeStyle = 'rgba(255, 255, 255, .85)'; g.lineWidth = 9; g.lineCap = 'round'; g.beginPath(); g.moveTo(-58, -14); g.lineTo(-14, -58); g.moveTo(-58, 20); g.lineTo(-40, 2); g.stroke();
    });
  }
  scrap(color: string) { return this.sprite('scrap' + color, 24, (g) => { g.fillStyle = color; g.fillRect(-9, -6, 18, 12); }); }

  add(img: HTMLCanvasElement, x: number, y: number, o: Partial<Bit>) {
    if (this.bits.length >= MAX) this.bits.shift();
    this.bits.push({ img, x, y, vx: 0, vy: 0, g: 0, rot: 0, vr: 0, s0: 0, s1: 40, s2: 0, t: 0, T: 1, bounce: false, add: false, wobble: 0, sway: 0, fade: false, home: null, ...o });
  }
  layer(T: number, draw: Layer['draw']) { this.layers.push({ t: 0, T, draw }); }
  later(ms: number, f: () => void) { const id = window.setTimeout(() => { this.timers.delete(id); f(); this.wake(); }, ms); this.timers.add(id); }

  /* ───────────── loop ───────────── */

  big() { return Math.min(this.w, this.h); }
  wake() {
    if (this.raf) return;
    this.last = performance.now();
    this.resize();
    const loop = (now: number) => {
      const dt = clamp((now - this.last) / 1000, 0.001, 0.04);
      this.last = now;
      this.draw(dt);
      if (this.bits.length || this.layers.length || this.heat > 0.01 || this.want > 0) this.raf = requestAnimationFrame(loop);
      else { this.raf = 0; this.g.clearRect(0, 0, this.w, this.h); this.frame.style.opacity = '0'; }
    };
    this.raf = requestAnimationFrame(loop);
  }
  resize() {
    const k = Math.min(devicePixelRatio || 1, 1.5), w = innerWidth, h = innerHeight;
    if (this.w !== w || this.h !== h || !this.canvas.width) { this.w = w; this.h = h; this.canvas.width = Math.round(w * k); this.canvas.height = Math.round(h * k); }
    this.g.setTransform(k, 0, 0, k, 0, 0);
  }

  private draw(dt: number) {
    const g = this.g, { w, h } = this;
    if (w !== innerWidth || h !== innerHeight) this.resize();
    g.clearRect(0, 0, this.w, this.h);
    this.flare = Math.max(0, this.flare - dt * 0.8);
    this.heat = lerp(this.heat, Math.max(this.want, Math.min(1.5, this.flare)), 1 - Math.exp(-6 * dt));
    if (this.heat > 0.01) this.burn(dt);
    this.frame.style.opacity = String(clamp(this.heat, 0, 1));
    for (const l of this.layers) { l.t += dt / l.T; if (l.t < 1) { g.save(); l.draw(g, l.t, this.w, this.h); g.restore(); } }
    this.layers = this.layers.filter((l) => l.t < 1);
    for (const b of this.bits) {
      b.t += dt / b.T;
      if (b.t >= 1) continue;
      b.vy += b.g * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.rot += b.vr * dt;
      if (b.home && b.t > 0.4) { const q = 1 - Math.exp(-dt * 34 * (b.t - 0.36)); b.x += (b.home.x - b.x) * q; b.y += (b.home.y - b.y) * q; b.vx *= 0.9; b.vy *= 0.9; }
      const s = b.t < 0.22 ? lerp(b.s0, b.s1, 1 - Math.pow(1 - b.t / 0.22, 3)) : lerp(b.s1, b.s2, Math.pow((b.t - 0.22) / 0.78, 3));
      if (b.bounce) {
        const r = s * 0.36;
        if (b.y > h - r && b.vy > 0) { b.y = h - r; b.vy *= -0.68; b.vr *= 0.8; }
        if ((b.x < r && b.vx < 0) || (b.x > w - r && b.vx > 0)) b.vx *= -0.8;
      }
      g.globalCompositeOperation = b.add ? 'lighter' : 'source-over';
      g.globalAlpha = b.fade ? (1 - b.t) ** 1.5 : clamp((1 - b.t) * 4, 0, 1);
      g.translate(b.x + (b.sway ? Math.sin(b.t * 9 + b.T * 40) * b.sway : 0) + (b.wobble ? rnd(-b.wobble, b.wobble) : 0), b.y + (b.wobble ? rnd(-b.wobble, b.wobble) : 0)); g.rotate(b.rot);
      g.drawImage(b.img, -s / 2, -s / 2, s, s);
      g.rotate(-b.rot);
      const k = this.canvas.width / this.w; g.setTransform(k, 0, 0, k, 0, 0);
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    this.bits = this.bits.filter((b) => b.t < 1);
  }

  /** Flames licking inwards from every edge, sparks from the title and the button. */
  private burn(dt: number) {
    const { w, h } = this, k = this.heat;
    this.spawn += dt * (calm ? 26 : 105) * Math.min(1.6, k);
    while (this.spawn > 1) {
      this.spawn--;
      const img = this.tongue(Math.floor(Math.random() * 3)), T = rnd(0.4, 0.85), side = Math.random() * (w * 2 + h * 1.5);
      // The bottom burns tall, the sides climb along the edge, the top only smoulders.
      if (side < w * 1.5) { const s = rnd(0.55, 1) * Math.min(210, h * 0.17) * (0.65 + k * 0.4); this.add(img, rnd(-10, w + 10), h - s * 0.1, { vx: rnd(-16, 16), vy: -rnd(60, 150) * k, rot: rnd(-0.18, 0.18), s0: s * 0.55, s1: s, s2: s * 0.25, T, add: true }); }
      else if (side < w * 2) { const s = rnd(60, 110); this.add(img, rnd(0, w), -s * 0.12, { vy: rnd(4, 26), rot: Math.PI + rnd(-0.3, 0.3), s0: s * 0.5, s1: s, s2: 10, T, add: true }); }
      else { const left = Math.random() < 0.5, s = rnd(90, 160) * (0.65 + k * 0.4), y = h * (1 - Math.pow(Math.random(), 1.25)); this.add(img, left ? -s * 0.1 : w + s * 0.1, y, { vx: (left ? 1 : -1) * rnd(4, 26), vy: -rnd(110, 230) * k, rot: (left ? 1 : -1) * rnd(0.05, 0.4), s0: s * 0.5, s1: s, s2: s * 0.2, T, add: true }); }
      if (this.want > 0 && Math.random() < 0.34) {
        const e = any(this.torches)?.()?.getBoundingClientRect();
        if (e?.width) this.add(this.glow('#ffd257'), rnd(e.left + 8, e.right - 8), e.top + rnd(0, 8), { vx: rnd(-34, 34), vy: -rnd(50, 170), s0: 12, s1: rnd(12, 26), s2: 1, T: rnd(0.5, 1), add: true });
      }
    }
  }

  /* ───────────── public ───────────── */

  blaze(on: boolean, torches: (() => Element | null)[] = []) {
    this.want = on ? 1 : 0; this.torches = torches;
    if (on) { this.flare = Math.max(this.flare, 1.5); this.wake(); }
  }
  /** Everything off at once, for leaving the screen. */
  stop() { this.want = this.flare = 0; for (const t of this.timers) clearTimeout(t); this.timers.clear(); this.bits.length = 0; this.layers.length = 0; }

  /**
   * Plays a reaction coming out of a face. `n` is the combo length: more taps, more madness.
   * `hit` is called on every beat that should shake the panel.
   */
  react(kind: EmoId, at: { x: number; y: number }, n: number, words: string[], hit: (cls: string) => void, foe: { x: number; y: number } = at, mood: Stage['mood'] = () => {}, sound: Stage['sound'] = () => {}) {
    const { w, h } = (this.resize(), this), p = Math.min(n, 8), many = calm ? 0.4 : 1, dir = at.x < w / 2 ? 1 : -1, big = Math.min(w, h), count = (v: number) => Math.round(v * many);
    SCENES[kind]?.(this, { x: at.x, y: at.y, foe, n, p, w, h, dir, big, count, hit, mood, sound, ru: words[0] === 'ХА' });
    switch (kind) {
      case 'laugh':
        for (let i = 0; i < count(8 + p * 4); i++) this.add(this.emoji(i % 4 ? '😂' : '🤣'), at.x, at.y, { vx: dir * rnd(-90, 420), vy: -rnd(380, 820), g: 1500, vr: rnd(-7, 7), s1: rnd(34, 52 + p * 5), s2: 24, T: rnd(1.7, 2.7), bounce: true });
        for (let i = 0; i < count(2 + p); i++) this.later(i * 95, () => this.add(this.word(any(words), any(['#ffd257', '#ffffff', '#8dfca0'])), rnd(w * 0.15, w * 0.85), rnd(h * 0.1, h * 0.8), { s0: 30, s1: rnd(110, 170), s2: 90, T: 0.75, vy: -40, rot: rnd(-0.3, 0.3) }));
        hit('giggle');
        break;
      case 'cool':
        this.add(this.rays(), at.x, at.y, { s0: 80, s1: big * (1.5 + p * 0.12), s2: big * 1.9, vr: dir * 1.5, T: 1.5 });
        this.add(this.emoji('😎'), dir > 0 ? -70 : w + 70, h * 0.8, { vx: dir * (w + 140) / 1.6, vr: dir * 5.5, s0: 90, s1: 120 + p * 9, s2: 120, T: 1.6 });
        for (let i = 0; i < count(7 + p * 3); i++) this.later(i * 45, () => this.add(this.emoji(any(['✨', '⭐', '💎'])), rnd(0, w), rnd(0, h * 0.9), { s1: rnd(26, 54), vr: rnd(-3, 3), T: rnd(0.5, 1) }));
        hit('groove');
        break;
      case 'scream':
        this.add(this.emoji('😱'), w / 2, h * 0.45, { s0: 40, s1: big * (0.85 + p * 0.07), s2: big * 1.5, wobble: calm ? 0 : 5 + p, T: 0.95 });
        for (let i = 0; i < count(6 + p * 3); i++) this.add(this.emoji(any(['💀', '👻', '😱'])), w / 2, h * 0.45, { vx: Math.cos(i * 2.4) * rnd(260, 620), vy: Math.sin(i * 2.4) * rnd(260, 620), vr: rnd(-6, 6), s1: rnd(34, 62), s2: 20, T: rnd(0.8, 1.3) });
        hit('quake');
        break;
      case 'clap':
        for (let i = 0; i < 3; i++) this.later(i * 260, () => {
          const s = 130 + p * 10, y = h * 0.45, T = 0.42;
          this.add(this.emoji('🤚'), -s * 0.4, y, { vx: (w / 2 - s * 0.05) / (T * 0.4), g: 0, rot: 0.25, s0: s, s1: s, s2: s * 0.8, T: T * 0.55 });
          this.add(this.emoji('✋'), w + s * 0.4, y, { vx: -(w / 2 - s * 0.05) / (T * 0.4), rot: -0.25, s0: s, s1: s, s2: s * 0.8, T: T * 0.55 });
          this.later(T * 400, () => {
            for (let k = 0; k < count(10 + p * 4); k++) this.add(this.scrap(any(['#ff5d7a', '#ffd257', '#5ce1ff', '#9bf06b', '#ffffff'])), w / 2, y, { vx: rnd(-520, 520), vy: -rnd(120, 760), g: 1200, vr: rnd(-14, 14), s0: 16, s1: rnd(14, 26), s2: 12, T: rnd(1, 1.8) });
            hit('squash');
          });
        });
        break;
      case 'fire':
        this.flare = Math.min(2.6, this.flare + 1.3 + p * 0.12);
        for (let i = 0; i < count(8 + p * 4); i++) this.later(i * 28, () => this.add(this.emoji('🔥'), rnd(0, w), h + 40, { vx: rnd(-60, 60), vy: -rnd(480, 1050), g: 420, vr: rnd(-2, 2), s0: 30, s1: rnd(44, 84 + p * 5), s2: 10, T: rnd(1, 1.7) }));
        hit('hot');
        break;
    }
    if (n > 1) this.add(this.word('×' + n, n >= 10 ? '#ff7bf2' : n >= 5 ? '#ff8a4c' : '#ffd257'), clamp(at.x, 70, w - 70), Math.max(60, at.y - 70), { s0: 60, s1: 130 + p * 12, s2: 100, vy: -46, T: 0.9 });
    this.wake();
  }
  /** Two side cannons leave the place and the retry button readable. */
  podium(x: number, y: number, top: boolean) {
    if (calm) return;
    this.resize();
    this.add(this.wave('#ffe696'), x, y, { s0: 36, s1: 160, s2: 320, fade: true, add: true, T: 0.65 });
    const colors = ['#ffd257', '#ff639f', '#73eaff', '#a8ff86', '#fff6b0'];
    const burst = (side: number) => {
      const speed = Math.min(this.w, 520), h = Math.min(this.h, 900);
      for (let i = 0; i < 32; i++) {
        const star = i % 8 === 0;
        this.add(star ? this.pic('star') : this.scrap(any(colors)), side > 0 ? 0 : this.w, h * 0.58, {
          vx: side * speed * rnd(0.08, 0.65), vy: -h * rnd(0.65, 1.35), g: h * 1.65,
          vr: rnd(-10, 10), s0: 4, s1: star ? 25 : rnd(9, 17), s2: 6, T: rnd(1.3, 2.1), sway: 10,
        });
      }
    };
    for (const side of [-1, 1]) {
      burst(side);
      if (top) this.later(340, () => burst(side));
    }
    this.wake();
  }

  /** A small feast for a purchase. */
  cheer(x: number, y: number, color: string) {
    this.resize();
    this.add(this.wave(color), x, y, { fade: true, s0: 40, s1: 300, s2: 460, T: 0.6, add: true });
    for (let i = 0; i < (calm ? 12 : 40); i++) { const a = Math.random() * TAU, v = rnd(120, 520); this.add(i % 3 ? this.glow(color) : this.emoji(any(['✨', '⭐'])), x, y, { vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120, g: 520, vr: rnd(-6, 6), s0: 10, s1: rnd(18, 40), s2: 6, T: rnd(0.7, 1.4), add: i % 3 > 0 }); }
    this.wake();
  }
  /** Every fifth tap in a row. */
  mega(word: string) {
    this.add(this.word(word, '#ffd257'), this.w / 2, this.h * 0.22, { s0: 40, s1: Math.min(this.w * 0.95, 460), s2: 300, T: 1.3, wobble: calm ? 0 : 2 });
    for (let i = 0; i < (calm ? 14 : 46); i++) this.add(this.scrap(any(['#ff5d7a', '#ffd257', '#5ce1ff', '#9bf06b', '#ff7bf2'])), rnd(0, this.w), -20, { vx: rnd(-80, 80), vy: rnd(120, 420), g: 360, vr: rnd(-12, 12), s0: 14, s1: rnd(14, 28), s2: 12, T: rnd(1.4, 2.4) });
    this.wake();
  }
}
