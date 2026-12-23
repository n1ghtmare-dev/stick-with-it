/** Scenes of the rotating reactions. Each one gets the stage and throws whatever is funny onto it. */
import { TAU, clamp } from '../core/math.ts';
import type { EmoId, Mood } from './emotes.ts';
import type { SoundName } from '../audio/audio.ts';
import { any, calm, rnd } from './party.ts';
import type { Party } from './party.ts';

export interface Stage {
  /** Face of the one who reacts, and of the other one. */
  x: number; y: number; foe: { x: number; y: number };
  /** Taps in a row, and the same limited to 8. */
  n: number; p: number; w: number; h: number;
  /** Direction from the first face to the middle of the screen. */
  dir: number; big: number;
  /** Fewer things for those who asked for less motion. */
  count: (n: number) => number;
  ru: boolean;
  hit: (cls: string) => void;
  /** Changes a face in the middle of the scene: 0 is the one who reacts. */
  mood: (who: 0 | 1, m: Mood) => void;
  sound: (n: SoundName, v?: number) => void;
}
type Scene = (g: Party, s: Stage) => void;

/** Sends a bit from one point to another in exactly `T` seconds along an arc. */
const toss = (from: { x: number; y: number }, to: { x: number; y: number }, T: number, gr: number) => ({ vx: (to.x - from.x) / T, vy: (to.y - from.y) / T - (gr * T) / 2, g: gr });
const flash = (g: Party, color: string, T = 0.35) => g.layer(T, (c, t, w, h) => { c.globalAlpha = (1 - t) * (calm ? 0.3 : 0.85); c.fillStyle = color; c.fillRect(0, 0, w, h); });

export const SCENES: Partial<Record<EmoId, Scene>> = {
  poop: (g, s) => {
    const { w, p } = s;
    for (let i = 0; i < s.count(10 + p * 4); i++) g.later(i * 70, () => g.add(g.emoji('💩'), rnd(0, w), -50, { vx: rnd(-60, 60), vy: rnd(120, 380), g: 1150, vr: rnd(-3, 3), s0: 30, s1: rnd(38, 62 + p * 5), s2: 34, T: rnd(1.6, 2.4), bounce: true }));
    // The big one lands on the other head.
    g.add(g.emoji('💩'), s.foe.x, -80, { ...toss({ x: s.foe.x, y: -80 }, { x: s.foe.x, y: s.foe.y - 40 }, 0.5, 900), s0: 90, s1: 104 + p * 6, s2: 100, T: 0.5 });
    g.later(500, () => { g.add(g.emoji('💩'), s.foe.x, s.foe.y - 42, { s0: 150, s1: 92 + p * 5, s2: 70, T: 1.5, wobble: 1 }); s.mood(1, 'hit'); s.hit('squash'); s.sound('splat'); });
    s.hit('giggle');
  },
  kiss: (g, s) => {
    const { foe } = s, T = 0.75;
    g.add(g.emoji('😘'), s.x, s.y - 20, { s0: 40, s1: 100, s2: 60, T: 0.8 });
    g.later(180, () => g.add(g.emoji('💋'), s.x, s.y - 10, { ...toss(s, foe, T, 700), vr: s.dir * 7, s0: 30, s1: 74 + s.p * 9, s2: 90, T }));
    g.later(180 + T * 1000, () => {
      g.add(g.emoji('💋'), foe.x + rnd(-16, 16), foe.y + rnd(-10, 16), { s0: 130, s1: 66 + s.p * 4, s2: 60, rot: rnd(-0.4, 0.4), T: 1.7 });
      for (let i = 0; i < s.count(12 + s.p * 3); i++) g.add(g.emoji(any(['❤️', '💖', '💕'])), foe.x, foe.y, { vx: rnd(-230, 230), vy: -rnd(120, 520), g: -40, sway: 14, s1: rnd(24, 48), s2: 12, T: rnd(1, 1.9) });
      g.add(g.wave('#ff7bb0'), foe.x, foe.y, { fade: true, s0: 20, s1: 230, s2: 330, T: 0.6 });
      s.mood(1, 'love'); s.hit('groove'); s.sound('star', 1);
    });
  },
  cry: (g, s) => {
    const { w, h, p } = s, top = 0.2 + p * 0.045;
    for (let i = 0; i < s.count(26 + p * 5); i++) g.later(i * 34, () => { for (const k of [-1, 1]) g.add(g.emoji('💧'), s.x + k * 16, s.y - 6, { vx: k * rnd(70, 330), vy: -rnd(260, 560), g: 1300, s1: rnd(16, 28), s2: 14, T: rnd(0.8, 1.2) }); });
    // The flood rises, brings fish and drains away.
    g.layer(3.4, (c, t) => {
      const rise = Math.sin(Math.min(1, t / 0.35) * Math.PI / 2) * (1 - clamp((t - 0.72) / 0.28, 0, 1) ** 2), Y = h * (1 - top * rise);
      for (const [o, col] of [[-12, '#7fd4ff66'], [0, '#2f9df0b8']] as const) {
        c.fillStyle = col; c.beginPath(); c.moveTo(0, h);
        for (let x = 0; x <= w + 12; x += 12) c.lineTo(x, Y + o + Math.sin(x * 0.024 + t * 26 + o) * 7 + Math.sin(x * 0.011 - t * 17) * 6);
        c.lineTo(w, h); c.fill();
      }
      c.textAlign = 'center'; c.textBaseline = 'middle';
      [['🐟', 0.1, 34], ['🦆', 0.45, 46], ['🐠', 0.75, 32]].forEach(([e, o, size], i) => {
        const duck = e === '🦆', x = ((o as number) * w + t * w * (duck ? 0.35 : 0.8) * (i % 2 ? 1 : -1) + w * 2) % w, y = duck ? Y - 12 + Math.sin(x * 0.024 + t * 26) * 7 : Math.max(Y + 40, Y + (h - Y) * (0.4 + i * 0.2));
        c.font = `${size}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`; c.fillText(e as string, x, y);
      });
    });
    s.hit('quake');
  },
  clown: (g, s) => {
    const { w, h, p } = s;
    for (let i = 0; i < s.count(4 + p); i++) g.later(i * 170, () => {
      const x = rnd(w * 0.12, w * 0.88);
      // Jack-in-the-box: up from the bottom, a wobble, and down.
      g.add(g.emoji('🤡'), x, h + 60, { vy: -rnd(700, 1080), g: 1250, rot: rnd(-0.3, 0.3), wobble: 2, s0: 70, s1: rnd(80, 116 + p * 6), s2: 80, T: 1.5 }); s.sound('honk', 1 + (i % 3) * 0.3);
    });
    for (let i = 0; i < s.count(6 + p * 2); i++) g.later(i * 80, () => g.add(g.emoji(any(['🎈', '🎈', '🎉', '🎪'])), rnd(0, w), h + 40, { vx: rnd(-20, 20), vy: -rnd(260, 480), sway: 22, s1: rnd(38, 62), s2: 44, T: rnd(1.7, 2.6) }));
    g.add(g.glow('#ff2a3c'), s.foe.x, s.foe.y + 4, { s0: 20, s1: 66, s2: 60, T: 1.7 });
    g.add(g.emoji('🔴'), s.foe.x, s.foe.y + 6, { s0: 90, s1: 30, s2: 28, T: 1.7 });
    s.hit('groove');
  },
  boo: (g, s) => {
    const { w, h, p } = s;
    g.layer(1.9, (c, t) => { const a = Math.sin(Math.min(1, t * 1.1) * Math.PI); c.fillStyle = `rgba(6, 4, 26, ${0.78 * a})`; c.fillRect(0, 0, w, h); });
    for (let i = 0; i < s.count(6 + p * 2); i++) g.later(i * 90, () => { const l = i % 2; g.add(g.emoji(i % 3 ? '👻' : '🦇'), l ? w + 40 : -40, rnd(h * 0.1, h * 0.85), { vx: (l ? -1 : 1) * rnd(170, 330), sway: 26, vy: rnd(-40, 40), s0: 50, s1: rnd(48, 84), s2: 60, T: rnd(1.5, 2.1) }); });
    g.later(620, () => { g.add(g.emoji('👻'), s.foe.x, s.foe.y, { s0: 20, s1: s.big * (0.7 + p * 0.06), s2: s.big * 1.1, wobble: calm ? 0 : 5, T: 0.8 }); g.add(g.word(s.ru ? 'БУ!' : 'BOO!', '#ffffff'), w / 2, h * 0.24, { s0: 60, s1: 300, s2: 320, wobble: calm ? 0 : 3, T: 0.9 }); s.mood(1, 'scream'); s.hit('quake'); s.sound('scream', 2); });
  },
  chicken: (g, s) => {
    const { w, h, p, dir } = s;
    for (let i = 0; i < s.count(4 + p); i++) g.later(i * 150, () => { const y = h - rnd(26, 70), v = rnd(260, 430); g.add(g.emoji('🐔'), dir > 0 ? -40 : w + 40, y, { vx: dir * v, sway: 5, rot: dir * 0.12, s0: 54, s1: rnd(52, 76), s2: 60, T: (w + 100) / v, wobble: 1.5 }); });
    // Eggs, and what comes out of them.
    for (let i = 0; i < s.count(4 + p); i++) g.later(200 + i * 130, () => {
      const to = { x: s.foe.x + rnd(-34, 34), y: s.foe.y + rnd(-24, 24) };
      g.add(g.emoji('🥚'), s.x, s.y, { ...toss(s, to, 0.5, 1300), vr: 12, s0: 24, s1: 38, s2: 38, T: 0.5 });
      g.later(500, () => { g.add(i % 2 ? g.emoji('🐣') : g.emoji('🍳'), to.x, to.y, { vy: -60, g: 330, s0: 70, s1: 46, s2: 40, T: 1.3 }); s.mood(1, 'hit'); if (i % 2 === 0) s.sound('splat', 0.5); });
    });
    s.hit('giggle');
  },
  rich: (g, s) => {
    const { w, p } = s;
    for (let i = 0; i < s.count(20 + p * 5); i++) g.later(i * 42, () => g.add(g.emoji(any(['💸', '💵', '💶', '💷'])), rnd(0, w), -40, { vy: rnd(150, 330), sway: 40, vr: rnd(-2.5, 2.5), s0: 40, s1: rnd(38, 62), s2: 40, T: rnd(1.9, 2.9) }));
    for (let i = 0; i < s.count(8 + p * 3); i++) g.add(g.pic('gem'), s.x, s.y, { vx: s.dir * rnd(-80, 440), vy: -rnd(420, 900), g: 1500, vr: rnd(-6, 6), s1: rnd(34, 50), s2: 26, T: rnd(1.6, 2.4), bounce: true });
    g.add(g.rays(['#ffd257', '#fff3b0']), s.x, s.y, { s0: 80, s1: s.big * 1.3, s2: s.big * 1.6, vr: 0.9, T: 1.9 });
    g.add(g.emoji('🤑'), s.x, s.y - 30, { s0: 40, s1: 120 + p * 8, s2: 90, vy: -30, T: 1.5 });
    s.hit('groove');
  },
  sleep: (g, s) => {
    const { w, h, p } = s;
    g.layer(3, (c, t) => { const a = Math.sin(Math.min(1, t) * Math.PI), lid = h * 0.24 * a; c.fillStyle = `rgba(8, 12, 40, ${0.5 * a})`; c.fillRect(0, 0, w, h); c.fillStyle = '#060a1e'; c.beginPath(); c.ellipse(w / 2, -h * 0.18, w, h * 0.18 + lid, 0, 0, TAU); c.fill(); c.beginPath(); c.ellipse(w / 2, h * 1.18, w, h * 0.18 + lid, 0, 0, TAU); c.fill(); });
    for (let i = 0; i < s.count(6 + p * 2); i++) g.later(i * 210, () => g.add(g.word('Z', any(['#bfe3ff', '#ffffff', '#d0c4ff'])), s.x + s.dir * 12, s.y - 34, { vx: s.dir * rnd(16, 70), vy: -rnd(80, 130), sway: 16, rot: rnd(-0.3, 0.3), s0: 26, s1: rnd(80, 130 + p * 10), s2: 150, T: 1.7 }));
    for (let i = 0; i < s.count(8); i++) g.later(i * 60, () => g.add(g.emoji(any(['🌙', '⭐', '🐑'])), rnd(0, w), rnd(h * 0.1, h * 0.85), { s1: rnd(24, 42), sway: 6, vy: -16, T: rnd(1.4, 2.4) }));
    s.hit('drowsy');
  },
  disco: (g, s) => {
    const { w, h, p } = s, cx = w / 2;
    g.layer(3.2, (c, t) => {
      const on = Math.min(1, t * 9) * Math.min(1, (1 - t) * 6), y = -70 + Math.min(1, t * 7) * (h * 0.13 + 70);
      c.fillStyle = `rgba(20, 6, 46, ${0.5 * on})`; c.fillRect(0, 0, w, h);
      c.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 8; i++) { const a = Math.PI / 2 + Math.sin(t * 9 + i * 1.7) * 1.1, col = ['#ff4f93', '#2fbcff', '#ffd257', '#8dfca0'][(i + Math.floor(t * 14)) % 4], q = c.createLinearGradient(cx, y, cx + Math.cos(a) * h, y + Math.sin(a) * h); q.addColorStop(0, col + '99'); q.addColorStop(1, col + '00'); c.globalAlpha = 0.6 * on; c.fillStyle = q; c.beginPath(); c.moveTo(cx, y); c.arc(cx, y, h, a - 0.09, a + 0.09); c.fill(); }
      c.globalCompositeOperation = 'source-over'; c.globalAlpha = on;
      const r = 40;
      c.strokeStyle = '#cfd9e6'; c.lineWidth = 3; c.beginPath(); c.moveTo(cx, 0); c.lineTo(cx, y - r); c.stroke();
      c.save(); c.beginPath(); c.arc(cx, y, r, 0, TAU); c.clip(); c.fillStyle = '#8fa3bd'; c.fillRect(cx - r, y - r, r * 2, r * 2);
      for (let i = -5; i < 6; i++) for (let j = -5; j < 6; j++) { const b = Math.sin(i * 2.1 + j * 3.7 + t * 40); c.fillStyle = b > 0.55 ? '#ffffff' : b > 0 ? '#dbe6f5' : '#6f86a8'; c.fillRect(cx + i * 9 + ((t * 60) % 9) - 4, y + j * 9 - 4, 7.5, 7.5); }
      c.restore();
    });
    for (let i = 0; i < s.count(5 + p); i++) g.later(i * 110, () => g.add(g.emoji(i % 2 ? '💃' : '🕺'), rnd(w * 0.08, w * 0.92), h - rnd(30, 90), { sway: 20, vy: -8, wobble: 1, s0: 40, s1: rnd(70, 100), s2: 80, T: 2.4 }));
    for (let i = 0; i < s.count(8 + p * 2); i++) g.later(i * 120, () => g.add(g.emoji(any(['🎵', '🎶', '✨'])), rnd(0, w), h * rnd(0.3, 0.9), { vy: -130, sway: 18, s1: rnd(28, 44), T: 1.3 }));
    s.hit('groove');
    for (const k of [1, 2]) g.later(k * 800, () => { s.hit('groove'); s.mood(0, 'clap'); s.mood(1, 'clap'); });
  },
  bomb: (g, s) => {
    const { w, h, p } = s, c = { x: w / 2, y: h * 0.46 }, T = 0.55;
    g.add(g.emoji('💣'), s.x, s.y, { ...toss(s, c, T, 1500), vr: s.dir * 9, s0: 40, s1: 90, s2: 104 + p * 8, T });
    g.later(T * 1000, () => g.add(g.emoji('💣'), c.x, c.y, { s0: 104 + p * 8, s1: 116 + p * 9, s2: 170 + p * 10, wobble: calm ? 0 : 3, T: 0.62 }));
    for (let i = 0; i < 12; i++) g.later(T * 1000 + i * 48, () => g.add(g.glow('#ffd257'), c.x + 34, c.y - 44, { vx: rnd(-120, 160), vy: -rnd(40, 220), s0: 8, s1: 28, T: 0.35, add: true }));
    g.later((T + 0.6) * 1000, () => {
      flash(g, '#fff6d8');
      g.add(g.emoji('💥'), c.x, c.y, { s0: 60, s1: s.big * (0.95 + p * 0.05), s2: s.big * 1.35, T: 0.7 });
      for (const [q, col] of [[0, '#ffffff'], [90, '#ff8a1f']] as const) g.later(q, () => g.add(g.wave(col), c.x, c.y, { fade: true, s0: 40, s1: s.big * 1.4, s2: s.big * 2.2, T: 0.7 }));
      for (let i = 0; i < s.count(24 + p * 4); i++) { const a = rnd(0, TAU), v = rnd(260, 900); g.add(i % 3 ? g.glow(any(['#ff8a1f', '#ffd257', '#ff3d1f'])) : g.emoji(any(['🔥', '💥', '💨'])), c.x, c.y, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 500, vr: rnd(-6, 6), s0: 20, s1: rnd(28, 72), s2: 8, T: rnd(0.6, 1.3), add: i % 3 > 0 }); }
      s.mood(0, 'laugh'); s.mood(1, 'scream'); s.hit('quake'); s.sound('boom');
    });
  },
  freeze: (g, s) => {
    const { w, h, p } = s;
    g.layer(2.8, (c, t) => {
      const a = Math.min(1, t * 5) * Math.min(1, (1 - t) * 4), q = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.52);
      q.addColorStop(0, 'rgba(190, 235, 255, 0)'); q.addColorStop(0.7, 'rgba(170, 225, 255, .45)'); q.addColorStop(1, 'rgba(240, 252, 255, .96)');
      c.globalAlpha = a; c.fillStyle = q; c.fillRect(0, 0, w, h);
      // Frost ferns creep in from the corners.
      c.strokeStyle = '#ffffff'; c.lineCap = 'round';
      const grow = Math.min(1, t * 3.2);
      for (let k = 0; k < 4; k++) for (let i = 0; i < 5; i++) {
        const X = k & 1 ? w : 0, Y = k & 2 ? h : 0, ang = Math.atan2(h / 2 - Y, w / 2 - X) + (i - 2) * 0.33, L = Math.min(w, h) * (0.5 - Math.abs(i - 2) * 0.07) * grow;
        c.lineWidth = 3; c.globalAlpha = a * 0.75; c.beginPath(); c.moveTo(X, Y); c.lineTo(X + Math.cos(ang) * L, Y + Math.sin(ang) * L); c.stroke();
        c.lineWidth = 1.8;
        for (let j = 2; j < 8; j++) { const f = j / 8, bx = X + Math.cos(ang) * L * f, by = Y + Math.sin(ang) * L * f, l = L * 0.2 * (1.1 - f); for (const z of [-0.8, 0.8]) { c.beginPath(); c.moveTo(bx, by); c.lineTo(bx + Math.cos(ang + z) * l, by + Math.sin(ang + z) * l); c.stroke(); } }
      }
    });
    for (let i = 0; i < s.count(22 + p * 4); i++) g.later(i * 40, () => g.add(g.emoji('❄️'), rnd(0, w), -30, { vy: rnd(190, 430), sway: 24, vr: rnd(-2, 2), s1: rnd(18, 44), s2: 20, T: rnd(1.5, 2.5) }));
    g.add(g.ice(), s.foe.x, s.foe.y, { s0: 200, s1: 128 + p * 5, s2: 124, T: 2.2, wobble: calm ? 0 : 1.5 });
    g.later(2100, () => { for (let i = 0; i < 12; i++) g.add(g.ice(), s.foe.x, s.foe.y, { vx: rnd(-420, 420), vy: -rnd(100, 520), g: 1300, vr: rnd(-9, 9), s0: 40, s1: rnd(20, 40), s2: 14, T: 0.9 }); s.sound('crack'); s.hit('squash'); });
    s.hit('quake');
  },
  ufo: (g, s) => {
    const { w, p } = s, X = s.foe.x, Y = Math.max(54, s.foe.y - 190);
    g.layer(2.9, (c, t) => {
      const fly = (u: number) => 1 - Math.pow(1 - clamp(u, 0, 1), 3), x = X + (t < 0.5 ? (1 - fly(t * 4.5)) * s.dir * -w : 0), away = clamp((t - 0.82) / 0.18, 0, 1), y = Y + Math.sin(t * 22) * 5 - away * away * 420, beam = Math.min(1, Math.max(0, (t - 0.2) * 9)) * (1 - clamp((t - 0.76) * 14, 0, 1));
      if (beam > 0) { const q = c.createLinearGradient(0, y, 0, s.foe.y + 70); q.addColorStop(0, 'rgba(160, 255, 190, .85)'); q.addColorStop(1, 'rgba(160, 255, 190, .1)'); c.globalAlpha = beam; c.fillStyle = q; c.beginPath(); c.moveTo(x - 24, y + 16); c.lineTo(x + 24, y + 16); c.lineTo(x + 74, s.foe.y + 70); c.lineTo(x - 74, s.foe.y + 70); c.fill(); c.globalAlpha = 1; }
      c.translate(x, y); c.rotate(Math.sin(t * 16) * 0.08 + away * 0.4); c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `${118 + p * 7}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`; c.fillText('🛸', 0, 0);
    });
    g.later(560, () => { s.mood(1, 'lift'); for (let i = 0; i < s.count(12 + p * 2); i++) g.later(i * 90, () => g.add(g.glow('#a0ffbe'), X + rnd(-46, 46), s.foe.y + 60, { vy: -rnd(120, 260), s1: rnd(12, 26), T: 1, add: true })); });
    for (let i = 0; i < s.count(3 + p); i++) g.later(200 + i * 160, () => g.add(g.emoji(any(['👽', '👾', '🐄'])), rnd(0, w), s.h + 30, { vy: -rnd(200, 420), sway: 26, vr: rnd(-1, 1), s1: rnd(36, 60), s2: 24, T: 2 }));
    s.hit('groove');
  },
  punch: (g, s) => {
    const { foe, p } = s, T = 0.3, n = Math.min(1 + Math.floor(s.n / 2), 4);
    for (let i = 0; i < n; i++) g.later(i * 250, () => {
      g.add(g.emoji('🥊'), s.x, s.y, { vx: (foe.x - s.x) / T, vy: (foe.y - s.y) / T, rot: s.dir > 0 ? 0.2 : -0.2, s0: 60, s1: 112 + p * 9, s2: 130 + p * 9, T });
      g.later(T * 880, () => {
        g.add(g.emoji('💥'), foe.x, foe.y, { s0: 40, s1: 170 + p * 10, s2: 190, rot: rnd(-0.5, 0.5), T: 0.35 });
        g.add(g.word(any(s.ru ? ['БАЦ!', 'ХРЯСЬ!', 'БУМ!'] : ['POW!', 'BAM!', 'WHAM!']), any(['#ffd257', '#ff8a4c', '#ffffff'])), clamp(foe.x, 110, s.w - 110) + rnd(-30, 30), foe.y - 74, { vy: -90, rot: rnd(-0.25, 0.25), s0: 60, s1: 180, s2: 130, T: 0.8 });
        for (let k = 0; k < s.count(8 + p); k++) { const a = rnd(0, TAU); g.add(g.emoji('⭐'), foe.x, foe.y, { vx: Math.cos(a) * rnd(200, 520), vy: Math.sin(a) * rnd(200, 520), vr: rnd(-8, 8), s0: 12, s1: rnd(20, 38), s2: 8, T: rnd(0.5, 0.9) }); }
        s.mood(1, 'hit'); s.hit('squash'); s.sound('punch', 1 + i * 0.2);
      });
    });
    g.later(n * 250 + 260, () => { s.mood(1, 'dizzy'); for (let k = 0; k < 5; k++) g.later(k * 130, () => g.add(g.emoji('💫'), foe.x + Math.cos(k * 1.26) * 44, foe.y - 46 + Math.sin(k * 1.26) * 12, { vx: -Math.sin(k) * 60, s1: 32, T: 0.9 })); });
  },
  tornado: (g, s) => {
    const { w, h, p } = s, junk = ['🐄', '🚗', '🏠', '🌳', '🐟', '👟', '🍕', '📦', '🚲'], from = s.dir > 0 ? -0.2 : 1.2, to = 1 - from;
    g.layer(2.7, (c, t) => {
      const X = (from + (to - from) * t) * w, a = Math.min(1, t * 8) * Math.min(1, (1 - t) * 8);
      for (let i = 0; i < 26; i++) { const u = i / 25, r = 16 + u * u * w * 0.3, x = X + Math.sin(t * 24 + u * 5) * 16 * (1 - u * 0.4), y = h * (0.98 - u * 0.86); c.globalAlpha = a * 0.34; c.strokeStyle = i % 3 ? '#cfdbe2' : '#8fa4b0'; c.lineWidth = 13 + u * 11; c.beginPath(); c.ellipse(x, y, r, r * 0.2, 0, t * 30 + i, t * 30 + i + 4.4); c.stroke(); }
      c.globalAlpha = a; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '44px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
      for (let i = 0; i < Math.min(junk.length, 5 + p); i++) { const u = 0.25 + ((i * 0.37 + t * 0.7) % 0.75), an = t * (13 + i) + i * 2, r = 30 + u * u * w * 0.36; c.save(); c.translate(X + Math.cos(an) * r, h * (0.98 - u * 0.86) + Math.sin(an) * r * 0.2); c.rotate(an); c.fillText(junk[i], 0, 0); c.restore(); }
    });
    for (let i = 0; i < s.count(16); i++) g.later(i * 90, () => g.add(g.emoji(any(['🍃', '🍂', '💨'])), s.dir > 0 ? -20 : w + 20, rnd(h * 0.2, h), { vx: s.dir * rnd(380, 760), vy: rnd(-160, 40), vr: rnd(-8, 8), s1: rnd(22, 40), T: 1.2 }));
    s.hit('spin');
  },
  tomato: (g, s) => {
    const { foe, p } = s;
    for (let i = 0; i < s.count(3 + p); i++) g.later(i * 150, () => {
      const far = i % 3 === 2, to = far ? { x: rnd(s.w * 0.15, s.w * 0.85), y: rnd(s.h * 0.15, s.h * 0.8) } : { x: foe.x + rnd(-30, 30), y: foe.y + rnd(-34, 26) }, T = 0.42;
      g.add(g.emoji('🍅'), s.x, s.y, { ...toss(s, to, T, 1700), vr: s.dir * 14, s0: 34, s1: 52, s2: far ? 90 : 56, T });
      g.later(T * 1000, () => {
        g.add(g.blot('#e8291c', i % 4), to.x, to.y, { vy: 14, g: 40, rot: rnd(0, TAU), s0: 30, s1: far ? rnd(150, 220) : rnd(84, 118), s2: far ? 170 : 90, T: 2.1 });
        for (let k = 0; k < 7; k++) g.add(g.glow('#ff4a30'), to.x, to.y, { vx: rnd(-300, 300), vy: -rnd(40, 360), g: 1200, s0: 8, s1: rnd(10, 22), s2: 4, T: 0.6 });
        if (!far) s.mood(1, 'hit');
        s.sound('splat', rnd(0.6, 1)); s.hit('squash');
      });
    });
  },
  cat: (g, s) => {
    const { w, h, p } = s;
    // A giant head peeks from below, prints walk over the screen, hearts everywhere.
    g.add(g.emoji('🐱'), w / 2, h + 130, { vy: -560, g: 640, s0: 250, s1: 280 + p * 14, s2: 270, T: 1.75 });
    for (let i = 0; i < s.count(9 + p); i++) g.later(i * 110, () => { const u = i / 9, x = w * (0.1 + u * 0.8), y = h * (0.72 - u * 0.5) + (i % 2 ? 26 : -26); g.add(g.emoji('🐾'), x, y, { rot: 0.9, s0: 74, s1: 52, s2: 46, T: 1.5 }); });
    for (let i = 0; i < s.count(7 + p * 2); i++) g.later(300 + i * 80, () => g.add(g.emoji(any(['💕', '🧶', '🐟', '❤️'])), rnd(0, w), h + 20, { vx: rnd(-60, 60), vy: -rnd(520, 900), g: 760, vr: rnd(-4, 4), s1: rnd(30, 50), s2: 26, T: 1.9 }));
    s.hit('giggle');
  },
  rocket: (g, s) => {
    const { w, h, p } = s;
    g.add(g.emoji('🚀'), s.x, s.y, { vy: -40, wobble: calm ? 0 : 3, s0: 50, s1: 104 + p * 8, s2: 110 + p * 8, T: 0.6, rot: -0.78 });
    for (let i = 0; i < s.count(22); i++) g.later(i * 26, () => g.add(g.emoji('💨'), s.x + rnd(-20, 20), s.y + 46, { vx: rnd(-240, 240), vy: rnd(20, 130), s0: 20, s1: rnd(36, 62), s2: 20, T: 0.8 }));
    g.later(600, () => {
      s.sound('fire'); s.hit('quake');
      g.add(g.emoji('🚀'), s.x, s.y - 20, { vy: -300, g: -2600, s0: 110 + p * 8, s1: 110 + p * 8, s2: 90, T: 0.8, rot: -0.78 });
      for (let i = 0; i < 16; i++) g.later(i * 24, () => g.add(g.glow(any(['#ff8a1f', '#ffd257', '#ff5a1f'])), s.x + rnd(-10, 10), s.y + 30 - i * i * 2, { vy: rnd(80, 280), s0: 30, s1: rnd(50, 84), s2: 10, T: 0.5, add: true }));
    });
    // Fireworks somewhere up there.
    for (let k = 0; k < s.count(3 + Math.floor(p / 2)); k++) g.later(1250 + k * 230, () => { const x = rnd(w * 0.15, w * 0.85), y = rnd(h * 0.1, h * 0.45), col = any(['#ffd257', '#ff4f93', '#5ce1ff', '#9bf06b']); for (let i = 0; i < 20; i++) { const a = (i / 20) * TAU, v = rnd(230, 330); g.add(g.glow(col), x, y, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 260, s0: 10, s1: 26, s2: 4, T: 1, add: true }); } g.add(g.glow('#ffffff'), x, y, { s0: 20, s1: 150, T: 0.4, add: true }); s.sound('clap', 3); });
  },
};
