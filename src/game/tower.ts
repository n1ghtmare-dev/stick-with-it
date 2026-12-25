/**
 * The climb. Every hundred metres is a zone with its own rule of movement; zones come in a new order each run,
 * and between them lies a resting place with two powers to choose from. Same seed, same tower.
 */
import { clamp, hash2, rng } from '../core/math.ts';
import { dcos, dsin } from '../core/dmath.ts';
import type { Builder } from './builder.ts';
import { ICE, SPIKE } from './builder.ts';
import { CLIMB_CHUNK, Plot } from './plot.ts';
import { METRE } from '../net/protocol.ts';

/** Zones are two chunks high. */
export const ZONE = (2 * CLIMB_CHUNK) / METRE;

/* ───────────── powers ───────────── */

export type PowerId = 'shield' | 'freeze' | 'wings' | 'magnet' | 'double' | 'boost';
/** `span`: metres the power lasts, 0 for one that is used at once or kept until needed. */
export const POWERS: { id: PowerId; ru: string; en: string; c: number; span: number }[] = [
  { id: 'shield', ru: 'Щит: спасёт один раз', en: 'Shield: saves you once', c: 0x5ce1ff, span: 0 },
  { id: 'freeze', ru: 'Лава замёрзла', en: 'The lava is frozen', c: 0xa9ecff, span: 0 },
  { id: 'wings', ru: 'Ещё один прыжок в воздухе', en: 'One more mid-air jump', c: 0xc9a2ff, span: 120 },
  { id: 'magnet', ru: 'Магнит для капель', en: 'Drop magnet', c: 0xff7a8a, span: 150 },
  { id: 'double', ru: 'Капли ×2', en: 'Drops ×2', c: 0xffd257, span: 150 },
  { id: 'boost', ru: 'Полетели!', en: 'Blast off!', c: 0xff9a4a, span: 0 },
];

/** The daily route has a twist of its own. */
export const TWISTS: { ru: string; en: string }[] = [
  { ru: 'лунные прыжки', en: 'moon jumps' }, { ru: 'капли ×2', en: 'drops ×2' }, { ru: 'взлёт на старте', en: 'a rocket start' }, { ru: 'щит на старте', en: 'a shield to start with' },
];

/**
 * Rules of the tower. A run is played back under the ones it was climbed by.
 * 0: the first tower. 1: idle powers are swapped, see Climb. 2: a look never comes back soon, shields are half as frequent.
 */
export const RULES = 2;
/** The daily route changes its rules overnight, never in the middle of a day: everybody climbs the same tower. */
const SINCE = 20813;
export const rulesOf = (day: number) => (day && day < SINCE ? 1 : RULES);

/* ───────────── zones ───────────── */

interface Zone { ru: string; en: string; biome: number; make(p: Plot, hard: number): void }

const steps = (p: Plot, rise: (k: number) => number, f: (x: number, y: number, side: number, k: number) => void) => {
  for (let k = 0; p.y > p.top + 110; k++) { f(p.side * p.n(110, 270), p.y, p.side, k); p.y -= rise(k); if (p.r() < 0.85) p.flip(); }
};

const ZONES: Zone[] = [
  { ru: 'Уступы', en: 'Ledges', biome: 0, make(p, hard) {
    steps(p, () => p.n(220, 290), (x, y, side) => {
      const k = p.r(), spiky = p.r() < hard * 0.55;
      if (k < 0.5) {
        const o = p.fit(y, (v) => p.b.isle(x, v, p.n(190, 290) - hard * 40, p.n(80, 170), { patch: spiky ? [[side > 0 ? 'r' : 'l', 0, 1, SPIKE], ['b', 0.1, 0.9, SPIKE]] : [] }));
        if (o && p.r() < hard * 0.5) p.b.crawler(o, 60 + hard * 50, p.r());
      } else if (k < 0.68) p.fit(y, (v) => p.b.crumble(x, v, 180));
      else if (k < 0.82) p.fit(y, (v) => p.b.isle(x, v, 170, 74, { move: { dx: -side * p.n(120, 220), T: 3.8 - hard } }));
      else p.fit(y, (v) => p.b.wall(x, v, 78, 230));
      if (p.r() < 0.6) p.gem(-x * 0.5, y - 110, -x * 0.75, y - 170);
      if (p.r() < hard * 0.4) p.saw(-x * 0.9, y - 50, 40, { dy: -130, T: 2.8 });
    });
  } },
  { ru: 'Грибы', en: 'Mushrooms', biome: 1, make(p, hard) {
    steps(p, () => 360, (x, y, side) => {
      const o = p.fit(y, (v) => p.b.isle(x, v, 250, 84));
      if (o) { p.grow(p.b.mush(o.x + side * 30, o.y - 34, -side * p.n(6, 15))); p.gem(x * 0.7, o.y - 250, x * 0.35, o.y - 340, -x * 0.1, o.y - 400); }
      p.fit(y - 170, (v) => p.b.crumble(-side * p.n(190, 280), v, 150, 58));
      if (p.r() < 0.25 + hard * 0.45) p.saw(0, y - 220, 40, { dx: side * 130, T: 3 - hard * 0.6 });
    });
  } },
  { ru: 'Каток', en: 'Ice Shaft', biome: 2, make(p, hard) {
    // Two rows of slippery walls: from one to the other and back, never standing still.
    let s = p.side;
    for (let y = p.y - 60; y > p.top + 120; y -= 235, s = -s) {
      p.fit(y, (v) => p.b.wall(s * p.n(195, 235), v, 74, p.n(230, 290), { mat: ICE, patch: p.r() < hard * 0.5 ? [[s > 0 ? 'r' : 'l', 0, 1, SPIKE], ['b', 0, 1, SPIKE]] : [] }), 4);
      if (p.r() < 0.55) p.gem(-s * 60, y - 60, 0, y - 110, s * 60, y - 160);
      if (p.r() < 0.22) p.orb(0, y - 40);
      if (p.r() < hard * 0.35) p.saw(0, y + 40, 36, { dy: -120, T: 2.6 });
    }
    for (const f of [0.22, 0.5, 0.78]) p.fit(p.y + (p.top - p.y) * f, (v) => p.b.ball(p.n(-34, 34), v, 52), 9);
  } },
  { ru: 'Фабрика', en: 'Factory', biome: 3, make(p, hard) {
    steps(p, () => p.n(290, 340), (x, y, side, k) => {
      if (k % 2) p.fit(y, (v) => p.b.isle(x, v, 200, 80, p.r() < 0.4 ? { move: { dx: -side * 140, T: 3.6 - hard } } : {}));
      else p.fit(y, (v) => p.b.gear(x, v, 104, 7, side * (0.6 + hard * 0.5)));
      if (p.r() < 0.45 + hard * 0.3) p.laser(y - 165, 2.8 - hard * 0.5, 0.36 + hard * 0.08);
      if (p.r() < 0.3 + hard * 0.3) p.saw(-x * 0.8, y - 20, 44, { dy: -120, T: 2.6 });
      if (p.r() < 0.6) p.gem(-x * 0.5, y - 80, -x * 0.5, y - 135);
    });
  } },
  { ru: 'Невесомость', en: 'Zero G', biome: 4, make(p, hard) {
    p.b.wind(0, (p.top + p.low) / 2, 1400, CLIMB_CHUNK, 0, -720); p.b.sim.winds[0].still = true;
    steps(p, () => 370, (x, y, side) => {
      const r = p.n(58, 88);
      const o = p.fit(y, (v) => p.b.ball(x, v, r));
      if (o) { p.b.sim.wells.push({ x: o.x, y: o.y, r: r + 105, g: 900 }); for (let i = 0; i < 3; i++) { const a = -0.6 - i * 0.95; p.gem(o.x + dcos(a) * (r + 62), o.y + dsin(a) * (r + 62)); } if (p.r() < hard * 0.5) p.b.crawler(o, 60, p.r()); }
      if (p.r() < 0.3 + hard * 0.5) p.saw(-x * 0.9, y - 60, 46, { dx: side * 120, dy: -90, T: 3.4 });
      if (p.r() < 0.3) p.orb(-x * 0.6, y - 190);
    });
  } },
  { ru: 'Пушки', en: 'Cannons', biome: 3, make(p, hard) {
    // Each gun swings around the line to the next one; the moment is up to the player.
    const at: [number, number][] = [];
    let s = p.side;
    for (let y = p.y - 60; y > p.top + 330; y -= 480, s = -s) at.push([s * p.n(110, 210), y]);
    const last: [number, number] = [s * 150, p.top + 130];
    p.fit(last[1], (v) => p.b.isle(last[0], v, 250, 80), 1);
    at.forEach(([x, y], i) => {
      const [tx, ty] = at[i + 1] ?? [last[0], last[1] - 70], dx = tx - x, d = Math.sqrt(dx * dx + (ty - y) ** 2), t = d / 1330;
      p.claim(x - 80, y - 80, x + 80, y + 80);
      // Rounded: phones may differ in the last digit of atan2.
      p.b.cannon(x, y, Math.round((Math.atan2(ty - 750 * t * t - y, dx) * 18000) / Math.PI) / 100, 9 + hard * 13, 2.6 - hard * 0.5);
      for (const f of [0.35, 0.55, 0.75]) p.gem(x + dx * f, y + (ty - y) * f - 14);
      if (i) p.saw(-Math.sign(dx) * 270, y - 190, 42, { dy: 130, T: 2.8 });
    });
    at.forEach(([x, y]) => p.fit(y + 40, (v) => p.b.crumble(-Math.sign(x) * p.n(200, 260), v, 160)));
  } },
  { ru: 'Сквозняк', en: 'Updraft', biome: 2, make(p, hard) {
    let s = p.side;
    const tall = Math.min(590, (p.y - p.top - 250) / (p.y - p.top > 1300 ? 2 : 1));
    for (let y = p.y; y > p.top + tall; y -= tall + 20, s = -s) {
      const x = s * 170;
      p.claim(x - 105, y - tall, x + 105, y);
      p.b.wind(x, y - tall / 2, 230, tall, 0, -2150);
      p.row(x, y - 90, y - tall + 50, 6, 45);
      for (const u of [90, 330]) p.fit(y - u, (v) => p.b.isle(-s * p.n(170, 240), v, 215, 76, p.r() < hard * 0.4 ? { patch: [['b', 0, 1, SPIKE]] } : {}), 5);
      if (p.r() < 0.25 + hard * 0.6) { const h = y - p.n(250, 420); p.b.saw(x - 70, h, 32, { dx: 140, T: 2.4 }); }
    }
    p.fit(p.top + 230, (v) => p.b.isle(-s * 120, v, 230, 80), 4);
  } },
  { ru: 'Ракеты', en: 'Rockets', biome: 0, make(p, hard) {
    const s = p.side, x = s * 190, y = p.y - 90, roof = p.top + 200;
    p.claim(x - 120, roof + 60, x + 120, y + 70);
    p.b.rocket(x, y, -90);
    p.b.wall(x, roof, 230, 72); p.claim(x - 115, roof - 36, x + 115, roof + 36);
    p.row(x - s * 82, y - 160, roof + 230, 9);
    // The slow way up for those who have missed it.
    for (let v = p.y, k = 0; v > p.top + 330; v -= 250, k++) {
      const w = -s * p.n(150, 250);
      p.fit(v, (q) => (k % 2 ? p.b.crumble(w, q, 170) : p.b.isle(w, q, 190, 80)), 4);
      if (p.r() < hard * 0.5) p.saw(-s * 60, v - 120, 36, { dy: -90, T: 2.6 });
    }
  } },
  { ru: 'Всё рушится', en: 'Falling Apart', biome: 0, make(p, hard) {
    steps(p, () => p.n(205, 250), (x, y, side) => {
      p.fit(y, (v) => p.b.crumble(x, v, p.n(150, 200) - hard * 25, 58, p.r() < 0.25 ? { move: { dx: -side * 130, T: 3.2 } } : {}));
      p.gem(x * 0.4, y - 120); if (p.r() < 0.5) p.gem(-x * 0.2, y - 165);
      if (p.r() < hard * 0.35) p.saw(-x * 0.95, y - 90, 38);
    });
  } },
  { ru: 'Качели', en: 'Swings', biome: 1, make(p, hard) {
    steps(p, () => 345, (x, y, side, k) => {
      if (k % 2) p.fit(y, (v) => p.b.wall(x * 0.75, v, 250, 60, { spin: side * (0.65 + hard * 0.5) }));
      else p.fit(y, (v) => p.b.wall(x * 0.75, v, 260, 62, { swing: 0.7 + hard * 0.3, swingT: 3.4 - hard * 0.7 }));
      p.fit(y - 60, (v) => p.b.ball(-side * 285, v, 42), 6);
      p.gem(-x * 0.4, y - 140, -x * 0.2, y - 190);
      if (p.r() < hard * 0.3) p.orb(-x * 0.7, y - 120);
    });
  } },
  { ru: 'Бочки', en: 'Barrels', biome: 4, make(p, hard) {
    steps(p, () => p.n(230, 275), (x, y, _side, k) => {
      if (k % 3 === 2) p.fit(y, (v) => p.b.isle(x, v, 200, 76)); else p.fit(y, (v) => p.b.barrel(x, v, p.n(-20, 20)));
      if (p.r() < 0.35) p.orb(-x * 0.7, y - 60); else p.gem(-x * 0.5, y - 100, -x * 0.7, y - 150);
      if (p.r() < 0.15 + hard * 0.4) p.saw(-x * 0.2, y - 130, 40, { dx: x > 0 ? 120 : -120, T: 3 });
    });
  } },
];
/** A rare gift: no dangers, drops everywhere and the lava dozes. */
const GOLD: Zone = { ru: 'Золото!', en: 'Gold Rush!', biome: 0, make(p) {
  steps(p, () => 300, (x, y, side, k) => {
    const o = p.fit(y, (v) => p.b.isle(x, v, 270, 84));
    if (o && k % 2) p.grow(p.b.mush(o.x, o.y - 34, -side * 9));
    for (let i = 0; i < 9; i++) p.gem(-x * 0.9 + ((i % 3) - 1) * 62, y - 150 + (Math.floor(i / 3) - 1) * 66);
  });
} };

const START = ZONES[0];
const golden = (k: number, seed: number) => k > 2 && hash2(k, seed, 5) % 6 === 0 && hash2(k - 1, seed, 5) % 6 !== 0;
/** Looks a zone may wear, by its place in ZONES: ice stays ice and mushrooms grow in the jungle, but ledges are at home anywhere. */
const WEAR = [[0, 1], [1], [2], [3], [4], [3, 0], [2, 4], [0, 4], [0, 1, 2], [1, 0], [4, 3]];
const line: { seed: number; ids: number[]; zones: Zone[] } = { seed: -1, ids: [], zones: [] };
/** All five looks in the first five zones, later never one of the last three; of the zones that fit comes one not seen the longest. */
function ordered(k: number, seed: number): Zone {
  if (line.seed !== seed) { line.seed = seed; line.ids = [0]; line.zones = [START]; }
  const { ids, zones } = line;
  while (zones.length <= k) {
    const i = zones.length, last = zones.slice(i < 5 ? 0 : -3).map((z) => z.biome), free = WEAR.map((w) => w.filter((b) => !last.includes(b)));
    const age = ZONES.map((_, q) => (free[q].length ? ids.lastIndexOf(q) : i)), old = Math.min(...age), pick = ZONES.map((_, q) => q).filter((q) => age[q] === old);
    const id = pick[hash2(i, seed, 9) % pick.length], biome = free[id][hash2(i, seed, 13) % free[id].length], gold = golden(i, seed);
    // Gold comes in the look that is due, so it repeats nothing either.
    ids.push(gold ? -1 : id); zones.push({ ...(gold ? GOLD : ZONES[id]), biome });
  }
  return zones[k];
}
/** Order of zones. Before rule 2: every kind once in random order, then all of them again in another one. */
function kind(k: number, seed: number, rules: number): Zone {
  if (k <= 0) return START;
  if (rules > 1) return ordered(k, seed);
  if (golden(k, seed)) return GOLD;
  const n = ZONES.length, round = (q: number) => {
    const r = rng(hash2(q, seed, 9)), a = ZONES.map((_, i) => i);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };
  const q = Math.floor((k - 1) / n), a = round(q), was = q ? round(q - 1)[n - 1] : 0;
  if (a[0] === was) [a[0], a[1]] = [a[1], a[0]];
  return ZONES[a[(k - 1) % n]];
}
export const zoneAt = (metres: number, seed: number, rules = RULES): { ru: string; en: string } => kind(Math.floor(metres / ZONE), seed, rules);
export const isGold = (metres: number, seed: number, rules = RULES) => zoneAt(metres, seed, rules).ru === GOLD.ru;

/** Two powers of a resting place. One place in six has a shield, and at least two without it lie between. */
function offer(k: number, seed: number, r: () => number): [number, number] {
  const n = POWERS.length - 1, a = Math.floor(r() * n), b = (a + 1 + Math.floor(r() * (n - 1))) % n, at = k - 1;
  if (at % 6 !== hash2(Math.floor(at / 6), seed, 21) % 4) return [a + 1, b + 1];
  return r() < 0.5 ? [0, a + 1] : [a + 1, 0];
}

/** Danger breathes instead of only growing: after a hard zone comes an easier one. */
export function hardness(chunk: number) {
  const k = chunk >> 1;
  return clamp(k / 11 + [-0.12, 0.02, 0.14][k % 3] + (chunk & 1) * 0.08, 0, 1);
}

export function towerChunk(i: number, seed: number, rules = RULES): Builder {
  const z = kind(i >> 1, seed, rules), p = new Plot(i, z.biome, hash2(i, seed, 77)), b = p.b;
  if (i === 0) {
    b.isle(0, 110, 520, 220); b.label(0, -330, 'Выше!', 'Climb!', 96);
    p.y = -240;
  } else if (!(i & 1)) {
    // The resting place: wide enough to breathe, two powers above it and room to pass on both sides.
    const y = p.low - 110, o = p.fit(y, (v) => b.isle(0, v, 330, 100), 1);
    if (o) b.rest = o;
    const n = POWERS.length;
    let a: number, c: number;
    if (rules > 1) [a, c] = offer(i >> 1, seed, p.r); else { a = Math.floor(p.r() * n); c = (a + 1 + Math.floor(p.r() * (n - 1))) % n; }
    b.power(-125, y - 180, a); b.power(125, y - 180, c);
    b.label(0, y - 300, z.ru, z.en, 66);
    p.claim(-200, y - 335, 200, y - 50);
    p.y = y - 400;
  }
  z.make(p, hardness(i));
  return p.done();
}

/* ───────────── lava ───────────── */

/** Cruising speed of the lava at a height, units a second. It grows slower and slower: a record is always possible. */
export const cruise = (metres: number) => 84 + 58 * (metres / (metres + 260)) + metres * 0.014;

/** The lava is a chaser, not a clock: it lags behind to let you breathe, hurries when you are far, and at times it erupts. */
export class Lava {
  y = 700;
  /** Seconds left: frozen, resting, about to erupt, erupting. */
  frozen = 0; calm = 0; warn = 0; rage = 0;
  private next = 150;
  /** Moves the lava; returns true when an eruption is announced. */
  step(dt: number, y: number, metres: number, easy: boolean): boolean {
    let told = false;
    if (metres >= this.next) {
      this.next = metres + 110 + ((metres * 37) % 90);
      if (!easy && this.frozen <= 0 && this.calm <= 0) { this.warn = 1.5; told = true; }
    }
    if (this.frozen > 0) { this.frozen -= dt; return told; }
    if (this.warn > 0) { this.warn -= dt; if (this.warn <= 0) this.rage = 2.6; }
    else if (this.rage > 0) { this.rage -= dt; if (this.rage <= 0) this.calm = 3; }
    else if (this.calm > 0) this.calm -= dt;
    const gap = clamp((this.y - y) / 1100, 0, 1), k = this.rage > 0 ? 1.9 : this.calm > 0 || easy ? 0.45 : 0.62 + gap * 0.7;
    this.y = Math.min(this.y - cruise(metres) * k * dt, y + 1250);
    return told;
  }
  /** A resting place has been reached: the lava falls back. */
  rest(y: number) { this.y = Math.max(this.y, y + 900); this.calm = 3.5; this.warn = this.rage = 0; }
}
