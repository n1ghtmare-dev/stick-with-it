/** Runtime: fixed-step simulation, input, camera and drawing. UI talks to it through `hooks`. */
import { TAU, clamp, damp, hash2, lerp } from '../core/math.ts';
import { haptic } from '../platform/telegram.ts';
import { sound } from '../audio/audio.ts';
import { Atlas } from '../render/atlas.ts';
import { Blob, skinColors } from '../render/blob.ts';
import type { Mood } from '../render/blob.ts';
import { HATS, SKINS } from './goods.ts';
import type { Skin } from './goods.ts';
import { Brain } from './brain.ts';
import { Eager, Sharpness } from './feel.ts';
import { Effects } from '../render/fx.ts';
import { GL, mixHex, rgba } from '../render/gl.ts';
import type { Mesh } from '../render/gl.ts';
import { powerIcon } from '../ui/power.ts';
import { PALETTES, terrainMesh } from '../render/terrain.ts';
import type { Builder, Hint, Label } from './builder.ts';
import { buildLevel } from './levels.ts';
import type { Look, Player, Relay } from '../net/protocol.ts';
import { DuelSim, INK_COST } from './duel.ts';
import type { DuelEvent } from './duel.ts';
import { Intro, LAND, POP } from './intro.ts';
import { R, STEP, Sim, laserOn } from './sim.ts';
import type { Body, SimEvent, Snapshot } from './sim.ts';
import { earn, persist, save } from './store.ts';
import type { Present } from './store.ts';
import { POWERS, ZONE, rulesOf } from './tower.ts';
import type { PowerId } from './tower.ts';
import { Climb, dailySeed } from './climb.ts';
import { aimOf, openLevel, pack, rewind, shoot, toShot } from './tape.ts';
import type { Shot, Tape } from './tape.ts';
import { Ghost, headStart } from './ghost.ts';
import { revive, worth } from './haven.ts';
import type { Spot } from './haven.ts';
import { CHUNK, METRE, Streamer, crystalPos, freeChunk, hasCrystal } from './worldgen.ts';

/** Somebody's best height, a line across the tower. */
export interface Mark { m: number; name: string; c: number; own?: boolean; /** Has to be beaten: reaching the same height is not enough. */ beat?: boolean; }
export type Mode = 'menu' | 'level' | 'climb' | 'free' | 'duel';
export { INK_COST };
export interface Hooks {
  hud(): void;
  win(gems: number, launches: number, ms: number): void;
  climbEnd(metres: number, gems: number): void;
  /** The blob has popped in a climb; the result comes a moment later. */
  popped(): void;
  /** A mark of a friend or the own record has been left behind. */
  passed(m: Mark): void;
  toast(ru: string, en: string): void;
  /** The player has launched in mid-air. */
  air(): void;
  /** The opening flight has begun or ended. */
  scene(): void;
  /** `paid` is what the crystal has really brought. */
  crystal(count: number, paid: number): void;
  /** The jar of the day is full. */
  full(p: Present): void;
  /** A played back run is over. */
  tapeEnd(): void;
  /** Duel traffic to the rival. */
  net(m: Relay, now: boolean): void;
  duelDead(metres: number, tick: number): void;
  /** The training rival has popped; nobody else would report it. */
  botDead(metres: number, tick: number): void;
}
interface Rival { p: Player; skin: Skin; blob: Blob; name: LabelTex; x: number; y: number; m: number; size: number }
/** A friend's played back climb next to the player. */
interface Shade { run: Ghost; skin: Skin; hat: string; blob: Blob; name: LabelTex }
interface LabelTex { l: Label; tex: WebGLTexture; w: number; h: number }
const PULL = 150;
const skinOf = (id?: string): Skin => SKINS.find((s) => s.id === id) ?? SKINS[0];
const hatOf = (id?: string) => (id && HATS.some((h) => h.id === id) ? id : '');
const REGIONS: [string, string][] = [['Каньон', 'Canyon'], ['Джунгли', 'Jungle'], ['Ледник', 'Glacier'], ['Фабрика', 'Factory'], ['Космос', 'Cosmos']];

export class Game {
  gl: GL;
  sim = new Sim();
  mode: Mode = 'menu';
  level = 0;
  paused = false;
  hooks!: Hooks;
  lang: 'ru' | 'en' = 'en';
  metres = 0;
  deaths = 0;
  /** Direction and distance to the nearest crystal (open world). */
  compass = { a: 0, d: 0, on: false };
  daily = false;
  /** Powers in use: metres (or seconds for ice) that are left. */
  powers: { id: PowerId; left: number }[] = [];
  /** Opening flight of a level, if one is playing. */
  intro: Intro | null = null;
  rival: Rival | null = null;
  fps = 60;
  /** A full-screen scene hides the world: no need to draw it. */
  covered = false;
  /** Fitting room: things the hero tries on, and where on the screen it stands (shares of the size). */
  stage: { skin: string; hat: string; trail: string; x: number; y: number } | null = null;

  private blob = new Blob();
  private fx = new Effects();
  private labels: LabelTex[] = [];
  private hints: Hint[] = [];
  private stream: Streamer | null = null;
  private start: Snapshot | null = null;
  private biome = 0;
  private sky = { top: 0, bot: 0, glow: 0 };
  private acc = 0; private last = 0; private time = 0; private slow = 1;
  private cam = { x: 0, y: 0, vx: 0, vy: 0, z: 1, roll: 0, shake: 0 };
  private css = { w: 1, h: 1 };
  private sharp = new Sharpness(Math.min(window.devicePixelRatio || 1, 2.5));
  private aim: { id: number; x0: number; y0: number; x: number; y: number } | null = null;
  private av = { x: 0, y: 0, p: 0 };
  private pre = new Float32Array(44);
  private after = 0; private over = false;
  private goo = 1e9; private climb: Climb | null = null;
  /** Launches of the run in progress, and the run that is being played back instead of the player. */
  private rec: Shot[] = []; private tick = 0; private tape: Tape | null = null; private next = 0; private actor: Look | null = null;
  private ghost: Shade | null = null;
  /** Speed of the playback. */
  rate = 1;
  private marks: { l: LabelTex; m: Mark; done: number }[] = []; private icons: WebGLTexture[] = [];
  private safe = { x: 0, y: 0 }; private savedAt = 0;
  /** Pops in a row since the last new place: after a few the open world offers an easier one. */
  private falls = 0;
  private eager = new Eager();
  /** Step at which the level was finished: the time everybody sees, the same as in the replay. */
  private wonAt = 0;
  private cannonKick = 0;
  private raw = 0;
  private menuT = 0;
  private duel: DuelSim | null = null; private clock = 0; private brain: Brain | null = null; private round = 0; private sentAt = 0; private heardAt = 0; private lead: number | null = null; private pace = 1; private jumpedAt = 0;
  /** Rewinds are hidden: the drawn position glides from the old guess to the truth. [me, rival] */
  private glide = [{ x: 0, y: 0 }, { x: 0, y: 0 }]; private popped = [false, false]; private deadSeen = [0, 0];
  private ink = 0; private inkHex = 0; private inkSeed = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.gl = new GL(canvas);
    this.resize();
    window.addEventListener('resize', () => this.resize());
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointermove', (e) => { if (this.aim?.id === e.pointerId) { this.aim.x = e.clientX; this.aim.y = e.clientY; } });
    window.addEventListener('pointerup', (e) => this.up(e));
    window.addEventListener('pointercancel', (e) => { if (this.aim?.id === e.pointerId) this.aim = null; });
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); location.reload(); });
  }

  async load(progress: (p: number) => void) { this.gl.atlas = await Atlas.load(this.gl, progress); }

  resize() {
    this.css.w = window.innerWidth; this.css.h = window.innerHeight;
    this.gl.resize(Math.round(this.css.w * this.sharp.scale), Math.round(this.css.h * this.sharp.scale));
  }

  /* ───────────── modes ───────────── */

  private clearWorld() {
    for (const b of this.sim.bodies) this.freeBody(b);
    for (const l of this.labels) this.gl.freeTexture(l.tex);
    if (this.rival) { this.gl.freeTexture(this.rival.name.tex); this.rival = null; }
    this.dropGhost();
    for (const q of this.marks) this.gl.freeTexture(q.l.tex);
    this.marks = []; this.climb = null; this.powers = []; this.rec = []; this.tick = 0; this.tape = null; this.next = 0; this.actor = null; this.rate = 1;
    this.duel = null; this.brain = null; this.ink = 0; this.lead = null; this.pace = 1; this.popped = [false, false]; this.deadSeen = [0, 0]; this.glide.forEach((g) => { g.x = g.y = 0; });
    this.labels = []; this.hints = []; this.stream = null; this.start = null;
    this.fx.clear(); this.blob.reset(); this.blob.size = 1;
    this.aim = null; this.after = 0; this.over = false; this.goo = 1e9; this.eager.drop(); this.metres = 0; this.deaths = 0; this.paused = false; this.acc = 0;
    this.compass.on = false;
    this.intro = null; this.fx.trailLife = 0.3;
  }
  private dropGhost() { if (this.ghost) { this.gl.freeTexture(this.ghost.name.tex); this.ghost = null; } }
  private freeBody(b: Body) { if (b.gfx) { this.gl.freeMesh(b.gfx as Mesh); b.gfx = undefined; } this.fx.forget(b); }

  private adopt(b: Builder) {
    this.hints.push(...b.hints);
    for (const l of b.labels) this.labels.push(this.makeLabel(l));
  }

  playMenu() {
    this.clearWorld();
    this.mode = 'menu';
    const b = buildLevel(0);
    this.sim = b.sim; this.sim.goal = null; this.sim.picks = [];
    this.setBiome(0, true); this.focus();
  }

  playLevel(i: number, opening = false) {
    this.clearWorld();
    this.mode = 'level'; this.level = i;
    const b = openLevel(i);
    this.sim = b.sim; this.adopt(b);
    this.start = this.sim.save();
    this.setBiome(b.biome, true); this.focus();
    if (opening && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.intro = new Intro(this.sim, this.sim.x, this.sim.y);
      this.fx.trailLife = 0.85; this.blob.size = 0;
      this.cam.x = this.intro.x; this.cam.y = this.intro.y - 40; this.cam.z = 1.15;
      sound.play('portal');
    }
    this.hooks.hud();
  }

  playClimb(daily: boolean, day: number) { this.tower(daily ? day : 0, daily ? dailySeed(day) : (Math.random() * 1e9) | 0); }
  private tower(day: number, seed: number, rules = rulesOf(day)) {
    this.clearWorld();
    this.mode = 'climb'; this.daily = day > 0;
    this.climb = new Climb(day, seed, (c) => this.adopt(c), (c) => this.unload(c), rules);
    this.sim = this.climb.sim; this.stream = this.climb.stream;
    this.goo = this.climb.lava.y;
    this.setBiome(0, true); this.focus();
    this.hooks.hud();
  }

  /** Goes on with a climb from the step it was left at. */
  resumeClimb(q: Tape) {
    this.tower(q.n, q.seed, q.rules ?? 0);
    const c = this.climb!;
    rewind(q, c);
    this.rec = q.shots.slice(); this.tick = q.end; this.metres = c.metres; this.powers = c.powers(); this.goo = c.lava.y;
    this.setBiome(this.localBiome(), true); this.focus(); this.hooks.hud();
  }
  /** Plays somebody's run back; `look` is what their blob wears. */
  playTape(q: Tape, look: Look) {
    if (q.kind === 'c') this.tower(q.n, q.seed, q.rules ?? 0); else this.playLevel(q.n);
    this.tape = q; this.actor = look; this.after = 0;
    // Nobody wants to watch a long look around before the first launch.
    const skip = (q.shots[0]?.t ?? 0) - 110;
    for (; this.tick < skip; this.tick++) { if (this.climb) this.climb.step(); else this.sim.step(); this.sim.events.length = 0; }
    this.focus(); this.hooks.hud();
  }
  /** A challenge: the player climbs the tower of the tape, and the friend's run climbs along as a ghost. */
  playDare(q: Tape, who: { name: string; look: Look }, ghost = true) {
    // The friend's own tower; swapping idle powers does not change it.
    this.tower(q.n, q.seed, Math.max(1, q.rules ?? 0));
    if (ghost) this.ghost = { run: new Ghost(q), skin: skinOf(who.look?.[0]), hat: hatOf(who.look?.[1]), blob: new Blob(), name: this.makeLabel({ x: 0, y: 0, ru: who.name, en: who.name, size: 25, rot: 0 }) };
    this.tick = headStart(q, this.climb!, this.ghost?.run ?? null);
    this.focus(); this.hooks.hud();
  }
  /** Twist of the daily route that is being climbed, -1 for none. */
  get twist(): number { return this.climb?.twist ?? -1; }
  get watching() { return !!this.tape; }
  /** Height of the climb by its own rules: the number on screen follows a frame later. */
  get height() { return this.climb?.metres ?? 0; }
  /** The run so far as a tape; ends at the current step. */
  record(): string {
    const c = this.climb;
    return pack({ kind: c ? 'c' : 'l', n: c ? c.day : this.level, seed: c?.seed ?? 0, end: this.tick, shots: this.rec, rules: c?.rules });
  }
  /** Launches of the played back run that are due now. */
  private feed() { const q = this.tape!; while (q.shots[this.next]?.t === this.tick) { shoot(this.sim, q.shots[this.next++]); this.flushEvents(); this.hooks.hud(); } }

  private unload(c: Builder) {
    c.sim.bodies.forEach((o) => this.freeBody(o));
    this.labels = this.labels.filter((t) => { if (!c.labels.includes(t.l)) return true; this.gl.freeTexture(t.tex); return false; });
  }
  /** Heights to beat on the way up; may arrive after the start. */
  setMarks(list: Mark[]) {
    for (const q of this.marks) this.gl.freeTexture(q.l.tex);
    this.marks = this.mode === 'climb' ? list.filter((q) => q.m > this.metres + 3).map((m) => ({ m, done: 0, l: this.makeLabel({ x: 0, y: -20 - m.m * METRE, ru: `${m.name} · ${m.m} м`, en: `${m.name} · ${m.m} m`, size: 34, rot: 0 }) })) : [];
  }
  /** One tower, two blobs, one deterministic world on both phones. */
  playDuel(seed: number, side: number, rival: Player, ms: number, round: number, bot = false) {
    this.clearWorld();
    this.mode = 'duel';
    this.duel = new DuelSim(seed, side, ms, (c) => this.adopt(c), (c) => c.sim.bodies.forEach((o) => this.freeBody(o)));
    this.sim = this.duel.sim;
    if (bot) { this.brain = new Brain(this.duel, 1 - side, seed); this.duel.local = true; }
    this.clock = 0; this.round = round; this.sentAt = 0; this.heardAt = performance.now();
    // Twins would be confusing: repaint the rival when both wear the same colour.
    const mine = this.skin().id, id = rival.skin !== mine ? rival.skin : mine === 'peach' ? 'lime' : 'peach', f = this.duel.f[1 - side];
    const name = this.makeLabel({ x: 0, y: 0, ru: rival.name, en: rival.name, size: 25, rot: 0 });
    this.rival = { p: rival, skin: SKINS.find((s) => s.id === id) ?? SKINS[2], blob: new Blob(), name, x: f.x, y: f.y, m: 0, size: 1 };
    this.setBiome(0, true); this.focus();
    this.hooks.hud();
  }
  /** Milliseconds since the rival's phone was last heard. */
  get silence() { return this.duel && !this.brain && !this.duel.over ? performance.now() - this.heardAt : 0; }
  get ammo() { return this.duel?.ammo() ?? 0; }

  /** Applies a relayed packet from the rival. */
  receive(m: Relay) {
    const d = this.duel;
    if (!d || m.t !== 'n' || m.r !== this.round || d.over) return;
    this.heardAt = performance.now();
    const was = d.f.map((p) => ({ x: p.x, y: p.y }));
    d.receive(m);
    d.f.forEach((p, i) => {
      const g = this.glide[i === d.side ? 0 : 1], x = was[i].x - p.x, y = was[i].y - p.y;
      if (Math.hypot(x, y) < 500) { g.x += x; g.y += y; }
    });
    // Both sides report how far ahead they feel. Latency cancels out, the clock difference remains.
    const lead = d.tick - m.k;
    this.lead = this.lead === null ? lead : lerp(this.lead, lead, 0.12);
    if (m.l > -9000) {
      const skew = ((this.lead - m.l) / 2) * STEP, lim = d.tick < d.go ? 0.2 : 0.04;
      // Far behind, for example after a phone call: catch up in one jump, then let both estimates settle.
      if (skew < -0.5 && this.heardAt - this.jumpedAt > 2500) { this.clock -= skew; this.lead = null; this.jumpedAt = this.heardAt; this.pace = 1; } else this.pace = 1 - clamp(skew * 1.5, -lim, lim);
    }
  }
  private sendDuel(now: boolean) {
    const d = this.duel;
    if (!d || d.over || this.brain) return;
    this.sentAt = performance.now();
    this.hooks.net(d.packet(this.round, this.lead ?? -9999), now);
  }
  throwInk() {
    const d = this.duel;
    if (!d || d.over || d.tick < d.go || d.ammo() < INK_COST || this.sim.dead) return;
    d.input(1);
    this.sendDuel(true);
  }

  playFree() {
    this.clearWorld();
    this.mode = 'free';
    this.sim = new Sim(); this.sim.air = 1;
    this.stream = new Streamer(this.sim, (k) => { const [x, y] = k.split(',').map(Number), c = freeChunk(x, y, new Set(save.free.cr)); this.adopt(c); return c; });
    this.stream.onDrop = (c) => this.unload(c);
    this.safe = save.free.x || save.free.y ? { x: save.free.x, y: save.free.y } : { x: 0, y: -110 };
    this.falls = 0; this.comeBack();
    this.setBiome(this.localBiome(), true); this.focus();
    this.hooks.hud();
  }

  restart() {
    if (this.intro || this.tape) return;
    this.rec = []; this.tick = 0; this.eager.drop();
    if (this.mode === 'level' && this.start) {
      this.sim.load(this.start); this.sim.launches = 0; this.sim.gems = 0; this.sim.events.length = 0;
      for (const b of this.sim.bodies) { b.px = b.x; b.py = b.y; b.pa = b.a; }
      this.sim.ox = this.sim.x; this.sim.oy = this.sim.y;
    } else if (this.mode === 'free') this.comeBack();
    this.blob.reset(); this.blob.size = 1; this.aim = null; this.after = 0; this.over = false; this.acc = 0;
    this.fx.ring(this.sim.x, this.sim.y, 60, this.color()[0]);
    this.hooks.hud();
  }

  private localBiome() {
    let best = this.biome, bd = 1e18;
    for (const b of this.sim.bodies) { const d = (b.x - this.sim.x) ** 2 + (b.y - this.sim.y) ** 2; if (d < bd) { bd = d; best = b.biome; } }
    return best;
  }
  private setBiome(b: number, now = false) {
    if (b !== this.biome || now) sound.setMood(b);
    this.biome = b;
    if (now) this.easeSky(1);
  }
  private focus() { const c = this.cam; c.x = this.sim.x; c.y = this.sim.y - 80; c.vx = c.vy = 0; c.roll = 0; c.shake = 0; c.z = 0.8; }
  /** Back to the remembered place of the open world, holding on to it. */
  private comeBack() {
    const s = this.sim;
    s.spawn(this.safe.x, this.safe.y); this.syncFree();
    const p = revive(s, this.safe, this.falls >= 4);
    if (this.falls >= 4) this.falls = 0;
    if (p) this.remember(p); else { this.safe = { x: 0, y: -110 }; s.spawn(0, -110); this.syncFree(); revive(s, this.safe); }
  }
  private remember(p: Spot) { this.safe = p; save.free.x = Math.round(p.x); save.free.y = Math.round(p.y); }

  private syncFree() {
    const cx = Math.round(this.sim.x / CHUNK), cy = Math.round(this.sim.y / CHUNK), k: string[] = [];
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) k.push(`${cx + i},${cy + j}`);
    this.stream!.sync(k);
  }

  skin(): Skin { return skinOf(this.stage?.skin ?? this.actor?.[0] ?? save.skin); }
  private hat() { return hatOf(this.stage?.hat ?? this.actor?.[1] ?? save.hat); }
  private trail() { return this.stage?.trail ?? this.actor?.[2] ?? save.trail; }
  private color() { return skinColors(this.skin(), this.time); }

  /* ───────────── input ───────────── */

  private down(e: PointerEvent) {
    sound.unlock();
    if (this.intro) { this.intro.fast = true; return; }
    if (this.aim || this.paused || this.tape || this.mode === 'menu' || this.sim.won) return;
    this.aim = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY };
  }
  private readAim() {
    const a = this.aim, v = this.av, q = this.tape?.shots[this.next];
    // A played back run shows its aim for a blink before every launch.
    if (q && q.t - this.tick < 40) { const w = aimOf(q); v.x = w.x; v.y = w.y; v.p = w.p; return v; }
    if (!a) { v.p = 0; return v; }
    const s = save.set.inv ? 1 : -1, dx = (a.x - a.x0) * s, dy = (a.y - a.y0) * s, l = Math.hypot(dx, dy);
    if (l < 12) { v.p = 0; return v; }
    // Undo the camera roll so the shot goes exactly where the finger says.
    const c = Math.cos(-this.cam.roll), n = Math.sin(-this.cam.roll);
    v.x = (dx * c - dy * n) / l; v.y = (dx * n + dy * c) / l; v.p = clamp((l - 12) / (PULL - 12), 0.02, 1);
    return v;
  }
  private up(e: PointerEvent) {
    if (this.aim?.id !== e.pointerId) return;
    const v = this.readAim(), p = v.p;
    this.aim = null;
    if (this.paused || (p <= 0 && !this.sim.cannon)) return;
    if (this.sim.canLaunch()) this.fire(v.x, v.y, p);
    else if (!this.sim.dead) this.eager.hold(v.x, v.y, p);
    v.p = p;
  }
  private fire(x: number, y: number, p: number) {
    const d = this.duel;
    if (d) {
      if (d.tick < d.go || d.over || !this.sim.canLaunch()) return;
      d.input(0, x, y, p); save.stat.launch++;
      this.sendDuel(true);
      return;
    }
    const q = toShot(x, y, p, this.tick);
    if (shoot(this.sim, q)) { if (this.mode !== 'free') this.rec.push(q); save.stat.launch++; this.flushEvents(); this.hooks.hud(); }
  }

  /* ───────────── simulation ───────────── */

  frame(now: number) {
    const raw = this.last ? (now - this.last) / 1000 : 1 / 60;
    this.last = now;
    const dt = clamp(raw, 0.001, 0.05);
    this.adapt(raw);
    this.raw = raw;
    if (!this.paused) this.update(dt);
    if (!this.covered) this.draw(dt);
  }

  /** Playback: long waits are hurried through, a launch in mid-air gets a moment to be seen. */
  private tempo(dt: number, aiming: boolean) {
    const s = this.sim, q = this.tape!.shots[this.next], idle = (s.at || s.cannon) && (!q || q.t - this.tick > 80);
    return damp(this.slow, this.rate * (idle ? 3 : aiming && !s.at && !s.cannon ? 0.5 : 1), 14, dt);
  }

  /** Lowers the resolution on slow devices instead of dropping frames, see feel.ts. */
  private adapt(raw: number) {
    if (raw > 0.2) return;
    this.fps = lerp(this.fps, 1 / Math.max(raw, 0.004), 0.05);
    // Under a full-screen scene nothing is drawn, so the frame time says nothing about drawing.
    if (!this.covered && this.sharp.frame(raw)) this.resize();
  }

  private update(dt: number) {
    const s = this.sim;
    this.time += dt;
    if (this.intro) { this.introUpdate(dt, this.intro); return; }
    const v = this.readAim(), aiming = v.p > 0 && s.canLaunch();
    // A shared clock cannot be slowed down, so there is no bullet time in duels.
    this.slow = this.mode === 'duel' ? 1 : this.tape ? this.tempo(dt, aiming) : damp(this.slow, aiming ? (s.at || s.cannon ? 0.45 : 0.16) : 1, aiming ? 18 : 26, dt);
    if (s.won) this.slow = damp(this.slow, 0.5, 6, dt);
    // A tape that never comes to its end would keep the viewer forever.
    if (this.tape && !this.over && this.tick > this.tape.end + 360) { this.over = true; this.hooks.tapeEnd(); }
    const g = dt * this.slow;
    if (this.mode === 'menu') this.menuPlay(dt);
    if (this.duel) {
      // Display frames drive the clock for even motion; `pace` nudges it towards the rival's.
      this.clock += Math.min(this.raw, 20) * this.pace;
      const tick = Math.floor(this.clock / STEP);
      this.duel.advance(tick);
      this.acc = this.clock - tick * STEP;
    } else {
      this.acc += g;
      while (this.acc >= STEP) {
        if (this.tape) this.feed();
        if (this.climb) this.climb.step(); else s.step();
        this.ghost?.run.step();
        this.tick++; this.acc -= STEP;
        if (s.events.length) this.flushEvents();
      }
    }
    const kept = this.eager.take(dt, !!s.at && !s.dead);
    if (kept) this.fire(kept.x, kept.y, kept.p);
    this.cannonKick = damp(this.cannonKick, 0, 9, dt);

    // In a duel the pop waits until both phones agree on it; the blob freezes for that blink.
    const k = this.acc / STEP, x = lerp(s.ox, s.x, k) + this.glide[0].x, y = lerp(s.oy, s.y, k) + this.glide[0].y, dead = this.duel ? this.popped[0] : s.dead;
    const look = aiming ? { x: v.x, y: v.y } : s.at ? { x: Math.sin(this.time * 0.7), y: s.ny * 0.2 - 0.1 } : { x: s.vx, y: s.vy };
    const mood: Mood = s.won ? 'happy' : aiming ? 'aim' : s.at ? 'idle' : s.vy > 900 ? 'scared' : 'fly';
    if (s.won && s.goal) {
      this.after += dt;
      const q = clamp(this.after / 0.6, 0, 1), a = this.after * 13, d = 46 * (1 - q);
      this.blob.size = 1 - q * q;
      this.blob.update(dt, s.goal.x + Math.cos(a) * d, s.goal.y + Math.sin(a) * d, 300, 0, null, null, look, mood);
      if (this.after > 1 && !this.over) { this.over = true; if (this.tape) this.hooks.tapeEnd(); else this.hooks.win(s.gems, s.launches, this.wonAt * STEP * 1000); }
    } else if (dead) {
      this.after += dt; this.blob.size = 0;
      if (this.after > (this.mode === 'climb' ? 0.9 : 0.55) && !this.over) {
        this.over = true;
        if (this.tape) this.hooks.tapeEnd(); else if (this.mode === 'climb') this.hooks.climbEnd(this.metres, s.gems); else if (!this.duel) { this.falls++; this.restart(); }
      }
    } else {
      this.blob.size = damp(this.blob.size, s.cannon ? 0.62 : 1, 16, dt);
      this.blob.update(g + dt * 0.25, x, y, s.at || s.cannon ? 0 : s.vx, s.at || s.cannon ? 0 : s.vy, s.at ? { x: s.nx, y: s.ny } : null, aiming ? v : null, look, mood);
      const moving = !s.at && !s.cannon && !s.dead;
      this.fx.trailAt(x, y, moving && Math.hypot(s.vx, s.vy) > 260);
      if (moving && Math.random() < dt * 34 && Math.hypot(s.vx, s.vy) > 480) this.fx.add(0, x, y, s.vx * 0.25, s.vy * 0.25, 0.5, 4 + Math.random() * 6, this.color()[0]);
      if (moving && this.trail() && Math.hypot(s.vx, s.vy) > 200) this.fx.emit(this.trail(), x, y, s.vx, s.vy, dt);
    }
    for (const b of s.bodies) if (b.kind === 'rocket' && b.st === 1) {
      const c = b.ca, n = b.sa;
      for (let i = 0; i < 2; i++) { this.fx.spark(b.x - c * 96, b.y - n * 96, -c * 420 + (Math.random() - 0.5) * 160, -n * 420 + (Math.random() - 0.5) * 160, Math.random() < 0.5 ? 0xffb03a : 0xff5a2a, 34); }
      this.fx.smoke(b.x - c * 100, b.y - n * 100, -c * 120, -n * 120, 0xd8c8c0, 20);
    }
    this.fx.update(g);
    this.modeUpdate(g);
    if (this.rival) this.duelUpdate(dt, this.rival);
    if (this.ghost) this.ghostUpdate(dt, g, this.ghost);
    this.moveCamera(dt, x, y, aiming ? v : null);
    this.easeSky(1 - Math.exp(-1.6 * dt));
  }
  private introUpdate(dt: number, a: Intro) {
    const s = this.sim, c = this.cam, fx = this.fx, [hex, dark] = this.color(), was = a.t, g = s.goal!, px = a.x, py = a.y;
    const step = dt * (a.fast ? 5 : 1);
    a.t += step;
    // Platforms, saws and lasers live on; only the player is not there yet.
    this.acc += step;
    while (this.acc >= STEP) { s.stepWorld(STEP); this.acc -= STEP; }
    s.events.length = 0;
    if (was < 0.22 && a.t >= 0.22) {
      fx.ring(g.x, g.y, 240, 0xffe9a0, 0.7); fx.burst(g.x, g.y, 44, 0xffd257, 820); fx.splash(g.x, g.y, 0, -1, 760, 34, hex, 3);
      this.blob.kick(0, -1, 520); c.shake = 13; sound.play('fire'); haptic('heavy');
    }
    const u = a.u;
    a.at(u);
    let x = a.x, y = a.y, size = 1.5;
    if (a.t < POP) {
      // A spiral out of the vortex: the win animation played backwards.
      const q = clamp((a.t - 0.2) / (POP - 0.2), 0, 1), w = a.t * 11, d = 62 * Math.sin(q * Math.PI);
      size = 1.7 * Math.min(1, q * 2.4); x += Math.cos(w) * d; y += Math.sin(w) * d;
    }
    a.vx = (a.x - px) / dt; a.vy = (a.y - py) / dt;
    const sp = Math.hypot(a.vx, a.vy), flying = u > 0 && u < 1, k = Math.min(1, 1500 / (sp || 1));
    if (was < POP && a.t >= POP) { sound.play('launch', 1); haptic('medium'); }
    if (flying) {
      fx.trailAt(x, y, true);
      if (Math.random() < step * 60) fx.add(0, x, y, a.vx * 0.12, a.vy * 0.12, 0.7, 7 + Math.random() * 9, Math.random() < 0.6 ? hex : dark);
      if (Math.random() < step * 40) fx.spark(x, y, (Math.random() - 0.5) * 200, (Math.random() - 0.5) * 200, 0xffe08a, 22);
      // Every gem on the way lights up and rings.
      for (const p of s.picks) if (p.kind === 'gem' && !this.lit.has(p.id) && Math.hypot(p.x - x, p.y - y) < 90) {
        this.lit.add(p.id); fx.ring(p.x, p.y, 190, 0xffe07a, 0.7); fx.burst(p.x, p.y, 26, 0xffc933, 560); sound.play('gem'); haptic('light');
      }
    }
    if (u >= 1) size = lerp(1.5, 1, clamp((a.t - POP - a.flight) / LAND, 0, 1));
    if (was < POP + a.flight && a.t >= POP + a.flight) {
      this.blob.kick(0, -1, 560); c.shake = 15; fx.ring(x, y, 190, hex, 0.5); fx.splash(x, y + 20, 0, -1, 760, 40, hex, 1.4); fx.splash(x, y + 20, 0, -1, 520, 18, dark, 1.4);
      if (s.at?.kind === 'solid') fx.stain(s.at, x, y + 26, 0, -1, 1200, dark);
      sound.play('stick', 1); haptic('heavy');
    }
    this.blob.size = size;
    this.blob.update(dt, x, y, flying ? a.vx * k : 0, flying ? a.vy * k : 0, u >= 1 ? { x: s.nx, y: s.ny } : null, null, flying ? { x: a.vx, y: a.vy } : { x: 0.3, y: -0.2 }, a.t < POP ? 'happy' : flying ? 'fly' : 'idle');
    fx.update(step);

    // Close chase: the map rushes past in pieces, it is a glimpse and not a plan. Leading keeps the view ahead open.
    const r = 1 - Math.exp(-(a.fast ? 24 : 12) * dt), lead = flying ? 0.13 : 0, reach = Math.min(this.css.w, this.css.h) / this.baseScale() * 0.3;
    c.x = lerp(c.x, x + clamp(a.vx * lead, -reach, reach), r); c.y = lerp(c.y, y - (flying ? 0 : 60) + clamp(a.vy * lead, -reach * 1.3, reach * 1.3), r);
    c.z = lerp(c.z, a.t < POP ? 1.1 : 1, 1 - Math.exp(-5 * dt));
    c.vx = c.vy = 0; c.roll = damp(c.roll, clamp(-a.vx * 0.00003, -0.06, 0.06), 4, dt); c.shake = damp(c.shake, 0, 7, dt);
    this.easeSky(1 - Math.exp(-1.6 * dt));
    if (a.t >= a.total) this.endIntro();
  }
  private endIntro() {
    this.intro = null; this.lit.clear(); this.fx.trailLife = 0.3;
    // The world has been running for show: put it back to the exact start.
    this.sim.load(this.start!); this.sim.launches = 0; this.sim.gems = 0; this.sim.events.length = 0;
    for (const b of this.sim.bodies) { b.px = b.x; b.py = b.y; b.pa = b.a; }
    this.sim.ox = this.sim.x; this.sim.oy = this.sim.y;
    this.sim.settle(); this.acc = 0; this.blob.size = 1; this.cam.vx = this.cam.vy = 0;
    this.hooks.scene();
  }
  private lit = new Set<number>();

  private skyF = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  /** Eases the sky towards the current biome. Float space: 8-bit easing would stall on small steps. */
  private easeSky(m: number) {
    const f = this.skyF, p = PALETTES[this.biome], c = [p.top, p.bot, p.glow];
    for (let i = 0; i < 9; i++) f[i] = lerp(f[i], (c[(i / 3) | 0] >> (16 - (i % 3) * 8)) & 255, m);
    const h = (i: number) => (Math.round(f[i]) << 16) | (Math.round(f[i + 1]) << 8) | Math.round(f[i + 2]);
    this.sky.top = h(0); this.sky.bot = h(3); this.sky.glow = h(6);
  }

  private duelUpdate(dt: number, r: Rival) {
    const d = this.duel!, s = this.sim, f = d.f[1 - d.side], now = performance.now(), k = this.acc / STEP, fade = Math.exp(-13 * dt);
    this.ink = Math.max(0, this.ink - dt);
    for (const g of this.glide) { g.x *= fade; g.y *= fade; }
    for (const e of d.out.splice(0)) this.duelEvent(e, r);
    [d.f[d.side], f].forEach((p, i) => {
      if (!p.dead) { this.deadSeen[i] = 0; return; }
      this.deadSeen[i] ||= now;
      if (!this.popped[i] && !d.over && (d.settled(p.deadAt) || now - this.deadSeen[i] > 450)) this.pop(i);
    });
    r.x = lerp(f.ox, f.x, k) + this.glide[1].x; r.y = lerp(f.oy, f.y, k) + this.glide[1].y;
    if (f.metres !== r.m) { r.m = f.metres; this.hooks.hud(); }
    r.blob.size = damp(r.blob.size, r.size, 14, dt);
    const l = Math.hypot(s.x - r.x, s.y - r.y) || 1;
    r.blob.update(dt, r.x, r.y, f.at ? 0 : f.vx, f.at ? 0 : f.vy, f.at ? { x: f.nx, y: f.ny } : null, null, f.at ? { x: (s.x - r.x) / l, y: (s.y - r.y) / l } : { x: f.vx, y: f.vy }, f.at ? 'idle' : f.safe > 0 ? 'scared' : 'fly');
    const fast = Math.hypot(f.vx, f.vy), away = !f.at && !f.dead && r.size > 0;
    this.fx.trailAt(r.x, r.y, away && fast > 260, 1);
    if (away && r.p.trail && fast > 200) this.fx.emit(r.p.trail, r.x, r.y, f.vx, f.vy, dt);
    this.brain?.think(dt);
    if (now - this.sentAt > 75) this.sendDuel(false);
  }

  /** Quiet on purpose: no sounds, splashes or shaking from a run that is long over. */
  private ghostUpdate(dt: number, g: number, h: Shade) {
    const { run, blob } = h, s = run.climb.sim, k = run.done ? 1 : this.acc / STEP, x = lerp(s.ox, s.x, k), y = lerp(s.oy, s.y, k), held = !!(s.at || s.cannon);
    blob.size = damp(blob.size, run.done ? 0 : s.cannon ? 0.62 : 1, run.done ? 9 : 16, dt);
    if (run.done && blob.size < 0.02) { this.dropGhost(); return; }
    blob.update(g + dt * 0.25, x, y, held ? 0 : s.vx, held ? 0 : s.vy, s.at ? { x: s.nx, y: s.ny } : null, null, s.at ? { x: Math.sin(this.time * 0.6 + 2), y: s.ny * 0.2 - 0.1 } : { x: s.vx, y: s.vy }, s.at ? 'idle' : s.vy > 900 ? 'scared' : 'fly');
    this.fx.trailAt(x, y, !held && !run.done && Math.hypot(s.vx, s.vy) > 260, 1);
  }

  private duelEvent(e: DuelEvent, r: Rival) {
    const d = this.duel!, fx = this.fx, mine = this.color(), his = skinColors(r.skin, this.time);
    switch (e.type) {
      case 'die': return;
      case 'ink':
        if (e.side === d.side) { fx.splash(e.x, e.y, 0, -1, 900, 30, mine[1], 0.7); sound.play('fire'); haptic('heavy'); }
        else { this.ink = 4; this.inkHex = his[1]; this.inkSeed = (Math.random() * 1e6) | 0; this.cam.shake = 9; sound.play('stick', 1); haptic('heavy'); }
        this.hooks.hud();
        return;
      case 'bump':
      case 'clash': {
        const hard = e.type === 'clash', q = clamp(e.v / 1100, 0, 1), hurt = e.id === d.side;
        this.blob.kick(e.nx, e.ny, hard ? 240 + q * 420 : 170); r.blob.kick(e.nx, e.ny, hard ? 240 + q * 420 : 170);
        fx.splash(e.x, e.y, e.nx, e.ny, hard ? 420 + q * 420 : 200, hard ? 16 + Math.round(q * 14) : 5, mine[0], hard ? 1.6 : 2.4);
        fx.splash(e.x, e.y, e.nx, e.ny, hard ? 420 + q * 420 : 200, hard ? 16 + Math.round(q * 14) : 5, his[0], hard ? 1.6 : 2.4);
        if (hard) { fx.ring(e.x, e.y, 90 + q * 80, 0xffffff, 0.32); fx.burst(e.x, e.y, 12, 0xfff0b0, 520); }
        this.cam.shake = Math.max(this.cam.shake, hard ? (hurt ? 20 : 12) : 4);
        sound.play('bounce'); if (hard) sound.play('stick', q);
        haptic(hard ? (hurt ? 'heavy' : 'medium') : 'soft');
        return;
      }
    }
    // Shared world and own blob: the usual effects. The rival gets quieter ones in own colour.
    if (e.side !== 1 - d.side || e.type === 'crack' || e.type === 'ignite') { this.onEvent(e); return; }
    const p = clamp(e.v / 1200, 0, 1);
    switch (e.type) {
      case 'stick':
        r.blob.kick(e.nx, e.ny, 60 + p * 460); fx.splash(e.x, e.y, e.nx, e.ny, 140 + p * 420, 4 + Math.round(p * 9), his[0], 1.35);
        if (e.body?.kind === 'solid') fx.stain(e.body, e.x, e.y, e.nx, e.ny, e.v, his[1]);
        sound.play('stick', p * 0.3);
        break;
      case 'launch': r.blob.kick(e.nx, e.ny, -220); fx.splash(e.x - e.nx * 16, e.y - e.ny * 16, -e.nx, -e.ny, 420, 9, his[0], 0.9); break;
      case 'air': r.blob.kick(e.nx, e.ny, -260); fx.ring(e.x, e.y, 80, his[0], 0.35); break;
      case 'bounce': r.blob.kick(e.nx, e.ny, 420); fx.ring(e.x, e.y, 80, 0xff8ac6, 0.4); break;
      case 'gem': fx.burst(e.x, e.y, 10, 0xffc933); break;
      case 'orb': fx.ring(e.x, e.y, 90, 0x7df6ff); break;
    }
  }

  /** 0 is me, 1 is the rival. */
  private pop(i: number) {
    const d = this.duel!, r = this.rival!;
    this.popped[i] = true;
    if (i === 0) {
      this.onEvent({ type: 'die', x: this.blob.x, y: this.blob.y, nx: 0, ny: -1, v: 0 });
      if (!d.over) this.hooks.duelDead(this.metres, Math.max(1, d.f[d.side].deadAt));
      return;
    }
    r.size = 0; r.blob.size = 0;
    if (this.brain && !d.over) this.hooks.botDead(r.m, Math.max(1, d.f[1 - d.side].deadAt));
    this.fx.splash(r.x, r.y, 0, -1, 760, 50, skinColors(r.skin, this.time)[0], 3); this.fx.ring(r.x, r.y, 140, 0xffffff, 0.4);
    sound.play('die');
  }
  /** The server's verdict is final: the loser pops, the winner becomes untouchable. */
  endDuel(win: boolean) {
    const d = this.duel;
    if (!d || d.over) return;
    d.finish();
    if (!this.popped[win ? 1 : 0]) this.pop(win ? 1 : 0);
  }

  private modeUpdate(g: number) {
    const s = this.sim;
    if (this.duel) {
      const f = this.duel.f[this.duel.side];
      if (f.metres > this.metres) { this.metres = f.metres; this.hooks.hud(); }
      this.goo = this.duel.goo();
      this.setBiome(this.localBiome());
    } else if (this.mode === 'climb') {
      const c = this.climb!, now = c.powers();
      if (c.metres > this.metres) { this.metres = c.metres; this.hooks.hud(); }
      this.setBiome(this.localBiome());
      if (c.lava.rage > 0 && !s.dead) this.cam.shake = Math.max(this.cam.shake, 3);
      this.goo = c.lava.y;
      if (now.length !== this.powers.length || now.some((q, i) => q.id !== this.powers[i].id || q.left !== this.powers[i].left)) { this.powers = now; this.hooks.hud(); }
      if (s.boost > 0) for (let i = 0; i < 3; i++) { this.fx.spark(s.x + (Math.random() - 0.5) * 30, s.y + 30, (Math.random() - 0.5) * 260, 500 + Math.random() * 300, Math.random() < 0.5 ? 0xffb03a : 0xff5a2a, 40); if (!i) this.fx.smoke(s.x, s.y + 40, 0, 160, 0xd8c8c0, 26); }
      for (const q of this.marks) if (!q.done && !s.dead && (q.m.beat ? this.metres > q.m.m : this.metres >= q.m.m)) {
        q.done = this.time; const c = q.m.own ? 0xffd257 : q.m.c, y = q.l.l.y;
        this.fx.ring(s.x, y, 260, c, 0.7); this.fx.burst(s.x, y, q.m.own ? 60 : 26, c, 760); sound.play(q.m.own ? 'win' : 'star', 1); haptic('success');
        if (q.m.own) this.cam.shake = 10;
        this.hooks.passed(q.m);
      }
    } else if (this.mode === 'free') {
      this.syncFree();
      const b = this.localBiome();
      if (b !== this.biome) { this.setBiome(b); this.hooks.toast(...REGIONS[b]); }
      if (s.at && s.stuckT > 0.2 && s.stuckT < 0.4 && worth(s)) {
        if (Math.hypot(s.x - this.safe.x, s.y - this.safe.y) > 60) this.falls = 0;
        this.remember({ x: s.x, y: s.y });
        if (this.time - this.savedAt > 6) { this.savedAt = this.time; persist(); }
      }
      if (!s.dead && s.airT > 3.4) { s.dead = true; this.onEvent({ type: 'die', x: s.x, y: s.y, nx: 0, ny: -1, v: 0 }); }
      const cx = Math.round(s.x / CHUNK), cy = Math.round(s.y / CHUNK), c = this.compass;
      let best = 1e18; c.on = false;
      for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) {
        if (!hasCrystal(cx + i, cy + j) || save.free.cr.includes(`${cx + i},${cy + j}`)) continue;
        const p = crystalPos(cx + i, cy + j), d = Math.hypot(p.x - s.x, p.y - s.y);
        if (d < best) { best = d; c.on = true; c.d = d; c.a = Math.atan2(p.y - s.y, p.x - s.x); }
      }
    }
  }

  /** The title screen hero hops around on its own. */
  private menuPlay(dt: number) {
    this.menuT -= dt;
    const s = this.sim;
    if (this.menuT > 0 || !s.at) { if (s.dead) { this.menuT = 1.2; s.spawn(-90, -20); this.blob.size = 1; this.after = 0; } return; }
    this.menuT = this.stage ? 0.55 + Math.random() * 0.5 : 1.5 + Math.random() * 1.6;
    const home = s.bodies[0], away = s.x > home.x + 40;
    const a = s.at !== home ? -2.25 : away ? -2 : -1.1;
    s.launch(Math.cos(a), Math.sin(a), s.at !== home ? 1 : this.stage ? 0.24 + Math.random() * 0.1 : 0.12 + Math.random() * 0.16);
  }

  /** Drops of the open world go through the jar of the day; returns what was really paid. */
  private pay(n: number) { const { paid, full } = earn(n); if (full) { persist(); this.hooks.full(full); } return paid; }
  private flushEvents() { const e = this.sim.events; for (let i = 0; i < e.length; i++) this.onEvent(e[i]); e.length = 0; }

  private onEvent(e: SimEvent) {
    const fx = this.fx, [a, b] = this.color(), quiet = this.mode === 'menu', play: typeof sound.play = (n, v) => { if (!quiet) sound.play(n, v); };
    switch (e.type) {
      case 'stick': {
        const p = clamp(e.v / 1200, 0, 1);
        this.blob.kick(e.nx, e.ny, 60 + p * 460);
        fx.splash(e.x, e.y, e.nx, e.ny, 140 + p * 520, 5 + Math.round(p * 15), a, 1.35);
        if (e.body?.kind === 'solid') fx.stain(e.body, e.x, e.y, e.nx, e.ny, e.v, b);
        this.cam.shake = Math.max(this.cam.shake, p * 7);
        play('stick', p); if (!quiet) haptic(p > 0.6 ? 'medium' : 'light');
        break;
      }
      case 'launch': this.blob.kick(e.nx, e.ny, -220); fx.splash(e.x - e.nx * 16, e.y - e.ny * 16, -e.nx, -e.ny, 200 + e.v * 0.32, 12, a, 0.9); play('launch', e.v / 1180); if (!quiet) haptic('soft'); break;
      case 'air': this.blob.kick(e.nx, e.ny, -260); fx.ring(e.x, e.y, 90, 0x7df6ff, 0.35); fx.splash(e.x, e.y, -e.nx, -e.ny, 520, 14, a, 0.8); play('air'); haptic('medium'); if (!quiet && !this.tape) this.hooks.air(); break;
      case 'bounce': this.blob.kick(e.nx, e.ny, 420); fx.ring(e.x, e.y, 90, 0xff8ac6, 0.4); fx.splash(e.x, e.y, e.nx, e.ny, 420, 10, a); if (e.body) e.body.tm = 0.5; play('bounce'); haptic('rigid'); break;
      case 'gem': fx.burst(e.x, e.y, 14, 0xffc933); fx.ring(e.x, e.y, 60, 0xffe07a, 0.35); if (!this.tape) save.stat.gems++; if (this.mode === 'free') this.pay(1); play('gem'); haptic('light'); this.hooks.hud(); break;
      case 'power': {
        const q = POWERS[e.id ?? 0];
        fx.ring(e.x, e.y, 240, q.c, 0.7); fx.burst(e.x, e.y, 40, q.c, 700); this.cam.shake = 8; play('orb'); play('reveal', 1); haptic('success'); if (q.id === 'freeze') play('freeze'); this.hooks.toast(q.ru, q.en); this.hooks.hud();
        break;
      }
      case 'saved': this.blob.kick(0, -1, 520); fx.ring(e.x, e.y, 220, 0x5ce1ff, 0.6); fx.burst(e.x, e.y, 36, 0x9beaff, 800); this.cam.shake = 16; play('boom'); play('air'); haptic('heavy'); this.hooks.hud(); break;
      case 'orb': fx.ring(e.x, e.y, 110, 0x7df6ff); fx.burst(e.x, e.y, 14, 0x3fe0ff); play('orb'); haptic('soft'); break;
      case 'crystal': {
        fx.burst(e.x, e.y, 46, 0xff6bf0, 720); fx.ring(e.x, e.y, 260, 0xff9bff, 0.8); this.cam.shake = 12; play('crystal'); haptic('success');
        save.free.cr.push(`${Math.round(e.x / CHUNK)},${Math.round((e.y + 190) / CHUNK)}`); const paid = this.pay(25); persist();
        this.hooks.crystal(save.free.cr.length, paid); this.hooks.hud();
        break;
      }
      case 'die':
        fx.splash(e.x, e.y, e.nx, e.ny, 760, 46, a, 3); fx.splash(e.x, e.y, 0, -1, 520, 20, b, 3); fx.ring(e.x, e.y, 130, 0xffffff, 0.35);
        for (const o of this.sim.bodies) if (o.kind === 'solid' && Math.hypot(o.x - e.x, o.y - e.y) < o.br + 60) fx.stain(o, e.x - e.nx * R, e.y - e.ny * R, e.nx, e.ny, 1300, b);
        this.cam.shake = 16; this.after = 0; this.over = false; this.aim = null;
        if (!quiet && !this.tape) { save.stat.deaths++; this.deaths++; haptic('error'); }
        play('die');
        if (this.mode === 'climb' && !this.tape) this.hooks.popped();
        break;
      case 'win': this.after = 0; this.over = false; this.wonAt = this.tick; fx.ring(e.x, e.y, 220, 0xffe9a0, 0.8); fx.burst(e.x, e.y, 60, 0xffd257, 900); for (const h of [0xff5d7a, 0x5ce1ff, 0x9bf06b, 0xffd23c]) for (let i = 0; i < 12; i++) fx.add(1, e.x, e.y, (Math.random() - 0.5) * 1100, -Math.random() * 1000, 1.4, 10 + Math.random() * 8, h, 1100, 1.2); play('win'); haptic('success'); break;
      case 'portal': fx.burst(e.x, e.y, 18, 0xb77bff, 500); fx.burst(e.nx, e.ny, 24, 0xffa04a, 600); fx.ring(e.nx, e.ny, 120, 0xffc08a); play('portal'); haptic('medium'); break;
      case 'cannon': this.cannonKick = -0.5; play('cannon'); haptic('light'); break;
      case 'fire': this.cannonKick = 1; this.cam.shake = 13; for (let i = 0; i < 12; i++) fx.smoke(e.x, e.y, e.nx * 260, e.ny * 260, 0xe9dff0, 30); fx.burst(e.x, e.y, 14, 0xffb04a, 600); play('fire'); haptic('heavy'); break;
      case 'ignite': play('ignite'); haptic('medium'); break;
      case 'boom': this.cam.shake = 20; fx.burst(e.x, e.y, 40, 0xff8a2a, 900); for (let i = 0; i < 16; i++) fx.smoke(e.x, e.y, 0, 0, 0xd8c8c0, 46); fx.debris(e.x, e.y, 14, 0xff7a1f); fx.ring(e.x, e.y, 200, 0xffd9a0, 0.5); play('boom'); haptic('heavy'); break;
      case 'zone': play('up'); haptic('success'); fx.ring(e.x, e.y, 300, PALETTES[this.biome].accent, 0.7); break;
      case 'rest': fx.ring(e.x, e.y, 200, 0xffffff, 0.5); break;
      case 'erupt': play('ignite'); haptic('heavy'); break;
      case 'thaw': play('crack'); this.hooks.hud(); break;
      case 'blast': this.cam.shake = 14; play('fire'); haptic('heavy'); break;
      case 'crack': play('crack'); break;
      case 'crumble': fx.debris(e.x, e.y, 22, PALETTES[e.body!.biome].dark); fx.debris(e.x, e.y, 14, PALETTES[e.body!.biome].base); play('crumble'); break;
    }
  }

  /* ───────────── camera ───────────── */

  private baseScale() { return Math.min(this.css.w, this.css.h) / 630; }
  private moveCamera(dt: number, x: number, y: number, aim: { x: number; y: number; p: number } | null) {
    const c = this.cam, s = this.sim, sp = s.at || s.cannon ? 0 : Math.hypot(s.vx, s.vy);
    const land = this.css.w > this.css.h, ax = land ? 230 : 150, ay = land ? 120 : 250;
    let tx = x + clamp(s.at ? 0 : s.vx * 0.2, -200, 200), ty = y - 60 + clamp(s.at ? 0 : s.vy * 0.16, -160, 260);
    if (aim) { tx += aim.x * aim.p * ax; ty += aim.y * aim.p * ay; }
    if (s.dead) { tx = c.x; ty = c.y; }
    if (s.won && s.goal) { tx = s.goal.x; ty = s.goal.y; }
    if (this.mode === 'climb' || this.mode === 'duel') tx *= 0.45;
    // On short screens the buttons reach higher, so the hero is lifted clear of them.
    if (this.mode === 'menu') { tx = 60 + Math.sin(this.time * 0.17) * 80; ty = land ? -60 : 60 + Math.max(0, 375 - this.css.h / 2) / this.baseScale(); }
    // The fitting room keeps the hero in the free part of the screen.
    if (this.stage && this.mode === 'menu') { const u = this.baseScale() * c.z; tx = s.x * 0.8 - 14 + ((0.5 - this.stage.x) * this.css.w) / u; ty = -62 + ((0.5 - this.stage.y) * this.css.h) / u; }
    const w = aim ? 5 : 6.5, n = Math.max(1, Math.ceil(dt / 0.01)), h = dt / n;
    for (let i = 0; i < n; i++) {
      c.vx += ((tx - c.x) * w * w - 2 * w * c.vx) * h; c.vy += ((ty - c.y) * w * w - 2 * w * c.vy) * h;
      c.x += c.vx * h; c.y += c.vy * h;
    }
    const z = this.stage && this.mode === 'menu' ? 1.6 : s.won ? 1.35 : 1 - clamp(sp / 1700, 0, 1) * 0.12 - (aim ? aim.p * 0.14 : 0);
    c.z = damp(c.z, z, s.won ? 3 : 3.4, dt);
    c.roll = damp(c.roll, this.mode === 'menu' ? Math.sin(this.time * 0.3) * 0.02 : clamp(s.at ? 0 : -s.vx * 0.00004, -0.045, 0.045), 3, dt);
    c.shake = damp(c.shake, 0, 9, dt);
  }

  /* ───────────── drawing ───────────── */

  private makeLabel(l: Label): LabelTex {
    const cv = document.createElement('canvas'), g = cv.getContext('2d')!, text = this.lang === 'ru' ? l.ru : l.en, px = 96;
    const font = `700 ${px}px "Balsamiq Sans", sans-serif`;
    g.font = font;
    cv.width = Math.ceil(g.measureText(text).width) + 40; cv.height = 150;
    g.font = font; g.textBaseline = 'middle'; g.fillStyle = '#fff';
    let x = 20;
    [...text].forEach((ch, i) => { g.save(); g.translate(x, 75 + Math.sin(i * 1.7) * 5); g.rotate(Math.sin(i * 2.3) * 0.05); g.fillText(ch, 0, 0); g.restore(); x += g.measureText(ch).width; });
    return { l, tex: this.gl.texture(cv), w: (cv.width * l.size) / px, h: (150 * l.size) / px };
  }

  private pose(b: Body, k: number) { const a = b.pa + (b.a - b.pa) * k; return { x: lerp(b.px, b.x, k), y: lerp(b.py, b.y, k), a, c: Math.cos(a), s: Math.sin(a) }; }

  private draw(dt: number) {
    const gl = this.gl, s = this.sim, c = this.cam, k = this.paused ? 1 : clamp(this.acc / STEP, 0, 1), t = this.time;
    const zoom = this.baseScale() * this.sharp.scale * c.z, sx = Math.sin(t * 71) * c.shake, sy = Math.cos(t * 83) * c.shake;
    const cx = c.x + sx, cy = c.y + sy, pal = PALETTES[this.biome];
    const vr = Math.hypot(gl.w, gl.h) / 2 / zoom, seen = (x: number, y: number, r: number) => Math.hypot(x - cx, y - cy) < vr + r;
    gl.begin();
    gl.drawSky(this.sky.top, this.sky.bot, this.sky.glow, c.x, c.y, t);
    this.parallax(cx, cy, zoom, vr);
    gl.setView(cx, cy, zoom, c.roll);

    for (const w of s.wells) if (seen(w.x, w.y, w.r)) {
      gl.sprite('glow', w.x, w.y, w.r * 2.3, w.r * 2.3, 0, rgba(pal.glow, 0.16, true));
      for (let i = 0; i < 3; i++) { const q = 1 - ((t * 0.28 + i / 3) % 1), d = w.r * 2 * (0.35 + q * 0.65); gl.sprite('ring', w.x, w.y, d, d, 0, rgba(pal.accent, 0.2 * Math.sin(q * Math.PI), true)); }
    }
    for (const w of s.winds) if (!w.still && seen(w.x, w.y, Math.hypot(w.w, w.h) / 2)) {
      const a = Math.atan2(w.fy, w.fx), up = Math.abs(w.fy) > Math.abs(w.fx), L = up ? w.h : w.w, W = up ? w.w : w.h;
      for (let i = 0; i < 26; i++) {
        const h = hash2(i, 7), f = ((t * (0.35 + (h % 100) / 200) + (h % 977) / 977) % 1), o = ((h >>> 8) % 1000) / 1000 - 0.5, d = (f - 0.5) * L;
        const ux = up ? 0 : Math.sign(w.fx), uy = up ? Math.sign(w.fy) : 0;
        gl.sprite('drop', w.x + ux * d + (up ? o * W + Math.sin(t * 2 + i) * 10 : 0), w.y + uy * d + (up ? 0 : o * W), 110, 6, up ? Math.PI / 2 * Math.sign(w.fy) : a, rgba(0xeafcff, 0.42 * Math.sin(f * Math.PI)));
      }
    }
    for (const l of this.labels) if (seen(l.l.x, l.l.y, l.w)) gl.image(l.tex, l.l.x, l.l.y + Math.sin(t * 1.3) * 5, l.w, l.h, l.l.rot + Math.sin(t * 0.9) * 0.012, rgba(mixHex(pal.glow, 0x6fe3ff, 0.6), 0.92));
    for (const h of this.hints) gl.sprite('arrow', h.x + Math.cos(h.a) * Math.sin(t * 3) * 8, h.y + Math.sin(h.a) * Math.sin(t * 3) * 8, 110, 44, h.a, rgba(0xd9f3f5, 0.3));

    // Saws turn behind the blocks: one that is sunk into the ground sticks out of a slot.
    for (const h of s.hazards) if (h.kind === 'saw' && seen(h.x, h.y, 90)) {
      if (h.move) gl.line(h.hx, h.hy, h.hx + h.move.dx, h.hy + h.move.dy, 5, rgba(0xffffff, 0.1)); gl.sprite('glow', h.x, h.y, h.r * 3.4, h.r * 3.4, 0, rgba(0xff4a4a, 0.18, true)); gl.sprite('saw', h.x, h.y, h.r * 2.16, h.r * 2.16, h.a);
    }
    // Terrain in passes, so neighbouring halos never darken a rim.
    const solid: { b: Body; m: Mesh; x: number; y: number; c: number; s: number }[] = [];
    for (const b of s.bodies) {
      if (b.kind !== 'solid' || b.off || !seen(b.x, b.y, b.br + 60)) continue;
      const p = this.pose(b, k);
      if (b.crumble && b.tm > 0) { p.x += Math.sin(t * 60 + b.seed) * 3; p.y += Math.cos(t * 53) * 2; }
      solid.push({ b, m: (b.gfx ??= terrainMesh(gl, b)) as Mesh, ...p });
    }
    for (const o of solid) gl.drawMesh(o.m, 0, gl.atlas.tex, o.x, o.y, o.c, o.s);
    gl.stencil('write');
    for (const o of solid) gl.drawMesh(o.m, 1, gl.atlas.fills[o.b.biome], o.x, o.y, o.c, o.s);
    for (const o of solid) gl.drawMesh(o.m, 2, gl.atlas.edges[o.b.biome], o.x, o.y, o.c, o.s);
    gl.stencil('test');
    this.fx.drawDecals(gl);
    gl.stencil('off');
    for (const o of solid) gl.drawMesh(o.m, 3, gl.atlas.tex, o.x, o.y, o.c, o.s);

    for (const b of s.bodies) {
      if (b.kind === 'solid' || b.off || !seen(b.x, b.y, 140)) continue;
      const p = this.pose(b, k);
      if (b.kind === 'barrel') gl.sprite('barrel', p.x, p.y + Math.sin(t * 1.6 + b.seed) * 2, 162, 95, p.a);
      else if (b.kind === 'rocket') { const j = b.st === 1 ? Math.sin(t * 90) * 2 : 0; gl.sprite('rocket', p.x + j, p.y, 200, 84, p.a); }
      else {
        b.tm = Math.max(0, b.tm - dt);
        const q = Math.sin(b.tm * 34) * b.tm * 0.5, w = 184 * (1 + q * 0.6), h = 105 * (1 - q);
        gl.sprite('mushroom', p.x + p.s * (h / 2 - 8), p.y - p.c * (h / 2 - 8), w, h, p.a);
      }
    }
    for (const l of s.lasers) this.laser(l, s.t, pal.accent);
    for (const q of s.cannons) if (seen(q.x, q.y, 120)) {
      const o = -this.cannonKick * 22, stretch = 1 + this.cannonKick * 0.12;
      gl.sprite('glow', q.x, q.y, 260, 260, 0, rgba(0xffb14a, 0.16 + 0.06 * Math.sin(t * 4), true));
      if (s.cannon === q) { for (let i = 1; i < 6; i++) gl.sprite('dot', q.x + Math.cos(q.a) * (90 + i * 34), q.y + Math.sin(q.a) * (90 + i * 34), 13 - i * 1.4, 13 - i * 1.4, 0, rgba(0xffffff, 0.75 - i * 0.11)); }
      gl.sprite('cannon', q.x + Math.cos(q.a) * o, q.y + Math.sin(q.a) * o, 158 * stretch, 81 / stretch, q.a);
    }
    s.portals.forEach((p, i) => { if (seen(p.x, p.y, 120)) this.vortex(p.x, p.y, 104, i % 2 ? 0xffa04a : 0xb77bff, i % 2 ? -1 : 1); });
    if (s.goal && seen(s.goal.x, s.goal.y, 200)) {
      this.vortex(s.goal.x, s.goal.y, 138, 0xffd257, 1);
      gl.sprite('star', s.goal.x, s.goal.y + Math.sin(t * 2.4) * 5, 54, 52, Math.sin(t * 1.7) * 0.2);
      if (Math.random() < dt * 14 && !this.paused) { const a = Math.random() * TAU; this.fx.spark(s.goal.x + Math.cos(a) * 80, s.goal.y + Math.sin(a) * 80, -Math.cos(a) * 130, -Math.sin(a) * 130, 0xffe08a, 16); }
    }
    for (const p of s.picks) {
      if (!seen(p.x, p.y, 80)) continue;
      const bob = Math.sin(t * 2.2 + p.id * 1.3) * 6;
      if (p.kind === 'orb') { const pop = p.off ? 0.25 : 1; gl.sprite('glow', p.x, p.y + bob, 170 * pop, 170 * pop, 0, rgba(0x3fe0ff, 0.35, true)); gl.sprite('orb', p.x, p.y + bob, 76 * pop, 76 * pop, 0, rgba(0xffffff, p.off ? 0.35 : 1)); }
      else if (!p.off && p.kind === 'gem') { gl.sprite('glow', p.x, p.y + bob, 104, 104, 0, rgba(0xffc933, 0.3, true)); const sq = 1 + Math.sin(t * 4 + p.id) * 0.05; gl.sprite('gem', p.x, p.y + bob, 33 * sq, 48 / sq, Math.sin(t * 1.5 + p.id) * 0.16); }
      else if (p.kind === 'power') { if (!p.off) this.drawPower(p.x, p.y + bob, POWERS[p.power ?? 0], t); }
      else if (!p.off) { gl.sprite('glow', p.x, p.y + bob, 330, 330, 0, rgba(0xff6bf0, 0.4 + 0.1 * Math.sin(t * 3), true)); gl.sprite('crystal', p.x, p.y + bob, 62, 126, Math.sin(t) * 0.08); }
    }
    for (const h of s.hazards) {
      if (h.kind === 'saw' || h.body?.off || !seen(h.x, h.y, 90)) continue;
      const wob = Math.sin(t * 13 + h.ph * 9) * 0.1, up = 12; gl.sprite('crawler', h.x + Math.sin(h.a) * up, h.y - Math.cos(h.a) * up, 66 * (h.speed < 0 ? -1 : 1), 62, h.a + wob);
    }

    const [ca] = this.color();
    const rv = this.rival;
    if (rv) {
      this.fx.drawTrail(gl, skinColors(rv.skin, t)[0], R * 0.8, 1, rv.p.trail);
      rv.blob.draw(gl, rv.skin, HATS.some((h) => h.id === rv.p.hat) ? rv.p.hat : '', false);
      if (rv.size > 0) gl.image(rv.name.tex, rv.x, rv.y - 66, rv.name.w, rv.name.h, 0, rgba(0xffffff, performance.now() - this.heardAt > 1200 ? 0.3 + 0.2 * Math.sin(t * 9) : 0.85));
      // A freshly knocked blob is protected for a moment; the ring shows it to both.
      const d = this.duel!;
      [d.f[d.side], d.f[1 - d.side]].forEach((f, i) => { if (f.safe > 0 && !f.dead) { const b = i ? rv.blob : this.blob; gl.sprite('ring', b.x, b.y, 84, 84, 0, rgba(0xffffff, Math.min(0.55, f.safe / 90))); } });
    }
    if (this.marks.length) this.drawMarks(seen, vr, cx, t);
    const gh = this.ghost;
    if (gh) {
      const { x, y, size } = gh.blob;
      this.fx.drawTrail(gl, skinColors(gh.skin, t)[0], R * 0.55, 1, '', 0.45);
      if (seen(x, y, 120)) { gh.blob.draw(gl, gh.skin, gh.hat, false, 0.4); gl.image(gh.name.tex, x, y - 66, gh.name.w, gh.name.h, 0, rgba(0xffffff, 0.5 * Math.min(1, size))); }
    }
    this.fx.drawTrail(gl, ca, R * (this.intro ? 1.5 : 0.8), 0, this.trail());
    if ((this.aim || this.tape) && this.av.p > 0 && s.canLaunch() && !s.cannon) this.drawAim(ca);
    this.blob.draw(gl, this.skin(), this.hat(), s.charge > 0 && !s.at && !s.cannon);
    if (this.mode === 'climb' && !s.dead) {
      const { x, y } = this.blob;
      if (s.guard > 0) gl.sprite('ring', x, y, 92, 92, 0, rgba(0xffffff, 0.35 + 0.35 * Math.sin(t * 30)));
      for (let i = 0; i < s.shield; i++) { const d = 88 + i * 16 + Math.sin(t * 3 + i) * 4; gl.sprite('glow', x, y, d * 1.7, d * 1.7, 0, rgba(0x5ce1ff, 0.22, true)); gl.sprite('ring', x, y, d, d, 0, rgba(0x9beaff, 0.85)); }
    }
    this.fx.draw(gl);
    if (this.goo < 1e8) this.drawGoo(cx, cy, vr, t);
    if (!this.intro) this.overlay(s, cx, cy, zoom);
    gl.flush();
  }

  private parallax(cx: number, cy: number, zoom: number, vr: number) {
    const gl = this.gl, t = this.time, pal = PALETTES[this.biome];
    for (const [f, cell, size, al, seed] of [[0.16, 620, 520, 0.2, 1], [0.34, 760, 640, 0.32, 2]] as const) {
      const px = cx * f, py = cy * f;
      gl.setView(px, py, zoom, this.cam.roll * f);
      const x0 = Math.floor((px - vr) / cell), x1 = Math.ceil((px + vr) / cell), y0 = Math.floor((py - vr) / cell), y1 = Math.ceil((py + vr) / cell);
      for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
        const h = hash2(i, j, seed);
        if (h % 5 > 2) continue;
        const w = size * (0.6 + ((h >>> 5) % 100) / 130);
        gl.sprite('rock' + ((h >>> 3) % 4), (i + ((h >>> 9) % 100) / 130) * cell, (j + ((h >>> 14) % 100) / 130) * cell + Math.sin(t * 0.3 + h) * 8, w * (h & 1024 ? 1 : -1), w * 0.63, 0, rgba(mixHex(this.sky.top, pal.rock, 0.8), al));
      }
    }
    // Drifting motes: dust, leaves, snow, embers or stars.
    const f = 0.62, px = cx * f, py = cy * f, B = this.biome, W = vr * 2 + 100;
    gl.setView(px, py, zoom, this.cam.roll * f);
    const wrap = (v: number, o: number) => ((((v - o) % W) + W) % W) + o;
    for (let i = 0; i < 44; i++) {
      const h = hash2(i, 3, 9), s = 0.5 + (h % 100) / 100, dy = [6, 34, 74, -46, 2][B] * s, dx = [14, 22, -18, 8, 3][B] * s;
      const x = wrap((h % 4096) + t * dx + Math.sin(t * 0.7 + i) * 24, px - W / 2), y = wrap(((h >>> 8) % 4096) + t * dy, py - W / 2);
      if (B === 1) gl.sprite('leaf', x, y, 20 * s, 9 * s, t * s + i, rgba(i % 3 ? 0x8fe05a : 0xf6ff9a, 0.45));
      else if (B === 2) gl.sprite('flake', x, y, 17 * s, 17 * s, t * 0.5 * s + i, rgba(0xffffff, 0.55));
      else if (B === 4) gl.sprite('glow', x, y, 11 * s, 11 * s, 0, rgba(i % 4 ? 0xffffff : 0xffb3ff, 0.5 + 0.45 * Math.sin(t * 2 + i), true));
      else gl.sprite('glow', x, y, 17 * s, 17 * s, 0, rgba(B === 3 ? 0xff9a4a : 0xbff0e8, B === 3 ? 0.7 : 0.35, true));
    }
  }

  private vortex(x: number, y: number, d: number, hex: number, dir: number) {
    const gl = this.gl, t = this.time * dir, pulse = 1 + Math.sin(this.time * 3) * 0.04;
    gl.sprite('glow', x, y, d * 2.5, d * 2.5, 0, rgba(hex, 0.5, true));
    gl.sprite('dot', x, y, d * 0.95 * pulse, d * 0.95 * pulse, 0, rgba(0x0d1a2c, 0.72));
    gl.sprite('swirl', x, y, d * 1.12, d * 1.12, t * 2.6, rgba(hex));
    gl.sprite('swirl', x, y, d * 0.76, d * 0.76, t * 4.2 + 1, rgba(mixHex(hex, 0xffffff, 0.55), 0.85));
    gl.sprite('ring', x, y, d * 1.14 * pulse, d * 1.14 * pulse, 0, rgba(mixHex(hex, 0xffffff, 0.3), 0.9));
  }

  private laser(l: { x1: number; y1: number; x2: number; y2: number; T: number; on: number; ph: number }, t: number, hex: number) {
    const gl = this.gl, on = laserOn(l, t), warn = !on && laserOn(l, t + 0.4), f = 1 + Math.sin(this.time * 50) * 0.14;
    if (on) {
      gl.line(l.x1, l.y1, l.x2, l.y2, 34 * f, rgba(0xff2a55, 0.3, true));
      gl.line(l.x1, l.y1, l.x2, l.y2, 12 * f, rgba(0xff4a6a));
      gl.line(l.x1, l.y1, l.x2, l.y2, 4.5, rgba(0xffffff));
      if (!this.paused && Math.random() < 0.4) for (const [x, y] of [[l.x1, l.y1], [l.x2, l.y2]]) this.fx.spark(x, y, (Math.random() - 0.5) * 300, (Math.random() - 0.5) * 300, 0xff6a80, 13);
    } else gl.line(l.x1, l.y1, l.x2, l.y2, warn ? 4 : 2, rgba(0xff4a6a, warn ? 0.35 + 0.35 * Math.sin(this.time * 40) : 0.16));
    for (const [x, y] of [[l.x1, l.y1], [l.x2, l.y2]]) { gl.sprite('dot', x, y, 36, 36, 0, rgba(0x2c1d33)); gl.sprite('dot', x, y, 19, 19, 0, rgba(on ? 0xff5a78 : hex, on ? 1 : 0.5)); }
  }

  private drawAim(hex: number) {
    const gl = this.gl, v = this.av, n = this.sim.preview(v.x, v.y, v.p, this.pre), len = this.pre.length / 2, light = mixHex(hex, 0xffffff, 0.55);
    for (let i = 1; i < n; i++) {
      const f = (i + (this.time * 5) % 1) / len;
      if (f >= 1) break;
      const a = this.pre, j = Math.min(i + 1, n - 1), q = (this.time * 5) % 1;
      const d = lerp(13, 5, f);
      gl.sprite('dot', lerp(a[i * 2], a[j * 2], q), lerp(a[i * 2 + 1], a[j * 2 + 1], q), d, d, 0, rgba(light, 0.9 * (1 - f)));
    }
    if (n < len) gl.sprite('ring', this.pre[n * 2 - 2], this.pre[n * 2 - 1], 46, 46, 0, rgba(light, 0.55));
    const d = 58 + v.p * 34, a = Math.atan2(v.y, v.x);
    gl.sprite('head', this.blob.x + v.x * d, this.blob.y + v.y * d, 24 + v.p * 12, 24 + v.p * 12, a, rgba(v.p >= 1 ? 0xffe07a : 0xffffff, 0.95));
  }

  private drawPower(x: number, y: number, q: (typeof POWERS)[number], t: number) {
    const gl = this.gl, k = 1 + Math.sin(t * 3 + x) * 0.05;
    gl.sprite('glow', x, y, 250, 250, 0, rgba(q.c, 0.42, true));
    gl.sprite('dot', x, y, 88 * k, 88 * k, 0, rgba(0x10263a, 0.72));
    gl.image((this.icons[POWERS.indexOf(q)] ??= gl.texture(powerIcon(q.id, 128))), x, y, 62, 62, Math.sin(t * 2 + x) * 0.1, rgba(0xffffff));
    gl.sprite('ring', x, y, 98 * k, 98 * k, 0, rgba(mixHex(q.c, 0xffffff, 0.25)));
  }
  private drawMarks(seen: (x: number, y: number, r: number) => boolean, vr: number, cx: number, t: number) {
    const gl = this.gl;
    for (const { l, m, done } of this.marks) {
      const y = l.l.y, age = done ? this.time - done : 0;
      if (age > 1.6 || !seen(cx, y, 60)) continue;
      const c = m.own ? 0xffd257 : mixHex(m.c, 0xffffff, 0.25), a = done ? 1 - age / 1.6 : 0.8, x0 = cx - vr, n = Math.ceil((vr * 2) / 44), off = (t * 26) % 44;
      for (let i = 0; i < n; i++) { const x = x0 + i * 44 + off - (x0 % 44); gl.line(x, y, x + 24, y, m.own ? 6 : 4, rgba(c, a * 0.75)); }
      const s = 1 + (done ? Math.min(0.3, age) : 0);
      // Below the line when the name of a zone hangs right above it.
      const up = -y % (ZONE * METRE), low = -y > 3000 && up > 300 && up < 425;
      gl.image(l.tex, cx, y + (low ? 30 : -26), l.w * s, l.h * s, 0, rgba(c, a));
    }
  }

  private drawGoo(cx: number, cy: number, vr: number, t: number) {
    const gl = this.gl, y = this.goo, x0 = cx - vr - 60, x1 = cx + vr + 60, bottom = cy + vr + 80;
    if (y > bottom) return;
    const v = this.climb?.lava, ice = v && v.frozen > 0, hot = v ? (v.rage > 0 ? 1 : v.warn > 0 ? 0.5 + 0.5 * Math.sin(t * 22) : 0) : 0, wave = ice ? 0.35 : 1 + hot * 1.3;
    if (ice) t = Math.floor(t * 0) + (v.frozen < 1.6 ? Math.sin(t * 50) * 0.03 : 0);
    const surf = (x: number, k: number) => y + (Math.sin(x * 0.011 + t * 1.9 + k) * 11 + Math.sin(x * 0.027 - t * 2.7 + k * 2) * 6) * wave + k * 14;
    const warm = (a: number, b: number, c: number) => (ice ? c : mixHex(a, b, hot));
    const n = 48, w = (x1 - x0) / n;
    if (hot > 0) gl.quad(x0, y - 190, x1, y - 190, x1, y + 20, x0, y + 20, rgba(0xff7a2a, 0), rgba(0xff7a2a, 0), rgba(0xff7a2a, 0.5 * hot), rgba(0xff7a2a, 0.5 * hot));
    for (const [k, top, bot, a] of [[-1.3, warm(0xff6fb0, 0xffb03a, 0xd9f6ff), warm(0xc02a8c, 0xe0301a, 0x6fc4e8), 0.45], [0, warm(0xff4d8f, 0xff5a1f, 0x8fdcf7), warm(0x5a1466, 0x8a1020, 0x1f5f92), 0.96]] as const)
      for (let i = 0; i < n; i++) {
        const a0 = x0 + i * w, a1 = a0 + w, y0 = surf(a0, k), y1 = surf(a1, k), b = Math.max(bottom, y + 40);
        const deep = rgba(mixHex(top, bot, 1), a), mid = rgba(top, a);
        gl.quad(a0, y0, a1, y1, a1, y1 + 260, a0, y0 + 260, mid, mid, deep, deep);
        if (b > y + 250) gl.quad(a0, y0 + 260, a1, y1 + 260, a1, b + 260, a0, b + 260, deep);
        if (k === 0) gl.quad(a0, y0, a1, y1, a1, y1 + 7, a0, y0 + 7, rgba(warm(0xffc4dd, 0xfff0a0, 0xffffff)));
      }
    for (let i = 0; i < 16; i++) { const h = hash2(i, 5), f = (t * (0.2 + (h % 50) / 160) + (h % 97) / 97) % 1, x = x0 + ((h % 1009) / 1009) * (x1 - x0), d = 8 + (h % 17); gl.sprite('dot', x, y + 230 * (1 - f) + 16, d * f, d * f, 0, rgba(warm(0xffa9d0, 0xffd257, 0xe8fbff), 0.7)); }
  }

  /** Screen-space extras: pointer to the goal and the finger guide. */
  private overlay(s: Sim, cx: number, cy: number, zoom: number) {
    const gl = this.gl, u = this.sharp.scale;
    gl.setView(gl.w / 2, gl.h / 2, 1, 0);
    let tx = 0, ty = 0, hex = 0xffd257, on = false, al = 1;
    if (this.mode === 'level' && s.goal && !s.won) { tx = s.goal.x; ty = s.goal.y; on = true; }
    else if (this.rival && this.rival.size > 0) { tx = this.rival.x; ty = this.rival.y; hex = skinColors(this.rival.skin, this.time)[0]; on = true; }
    else if (this.ghost && !this.ghost.run.done) { tx = this.ghost.blob.x; ty = this.ghost.blob.y; hex = skinColors(this.ghost.skin, this.time)[0]; on = true; al = 0.6; }
    else if (this.mode === 'free' && this.compass.on) { tx = s.x + Math.cos(this.compass.a) * this.compass.d; ty = s.y + Math.sin(this.compass.a) * this.compass.d; hex = 0xff7bf2; on = true; }
    if (on) {
      const x = (tx - cx) * zoom, y = (ty - cy) * zoom, mx = gl.w / 2 - 34 * u, top = gl.h / 2 - 104 * u, bot = gl.h / 2 - 40 * u, my = y < 0 ? top : bot;
      if (Math.abs(x) > mx || Math.abs(y) > my) {
        const q = Math.min(mx / Math.abs(x || 1), my / Math.abs(y || 1)), a = Math.atan2(y, x), p = 1 + Math.sin(this.time * 4) * 0.08;
        const X = gl.w / 2 + x * q, Y = gl.h / 2 + y * q;
        gl.sprite('dot', X, Y, 38 * u * p, 38 * u * p, 0, rgba(0x0b1c26, 0.6 * al));
        gl.sprite('head', X + Math.cos(a) * 2 * u, Y + Math.sin(a) * 2 * u, 18 * u, 18 * u, a, rgba(hex, al));
      }
    }
    const v = this.climb?.lava;
    if (v && !s.dead) {
      // The lava is still out of sight: the lower edge tells how close it is and when it erupts.
      const gap = (this.goo - cy) * zoom - gl.h / 2, k = v.frozen > 0 ? 0 : v.warn > 0 || v.rage > 0 ? 0.55 + 0.3 * Math.sin(this.time * 14) : clamp(1 - gap / (260 * zoom), 0, 1) * 0.4;
      if (gap > -20 && k > 0) { const h = gl.h / 2, w = gl.w / 2, H = 120 * u * (0.6 + k), c = v.rage > 0 || v.warn > 0 ? 0xff6a1f : 0xff4d8f; gl.quad(-w + w, h * 2 - H, w * 2, h * 2 - H, w * 2, h * 2, 0, h * 2, rgba(c, 0), rgba(c, 0), rgba(c, k), rgba(c, k)); }
    }
    if (this.ink > 0) {
      const m = Math.min(gl.w, gl.h), al = clamp(this.ink / 1.2, 0, 1);
      for (let i = 0; i < 9; i++) {
        const h = hash2(i, this.inkSeed), d = m * (0.5 + (h % 100) / 170), slide = (4 - this.ink) * m * 0.02 * (1 + (h % 3));
        gl.sprite('splat' + (h % 4), gl.w * (((h >>> 7) % 100) / 100), gl.h * (0.12 + (((i * 37 + (h >>> 14)) % 100) / 100) * 0.76) + slide, d, d, h % 6, rgba(this.inkHex, 0.93 * al));
      }
    }
    const a = this.aim;
    if (a && this.av.p > 0) {
      const x0 = a.x0 * u, y0 = a.y0 * u, l = Math.hypot(a.x - a.x0, a.y - a.y0), m = Math.min(1, PULL / l), x = (a.x0 + (a.x - a.x0) * m) * u, y = (a.y0 + (a.y - a.y0) * m) * u;
      gl.line(x0, y0, x, y, 5 * u, rgba(0xffffff, 0.05), rgba(0xffffff, 0.28));
      gl.sprite('ring', x0, y0, 34 * u, 34 * u, 0, rgba(0xffffff, 0.22));
      gl.sprite('dot', x, y, 26 * u, 26 * u, 0, rgba(0xffffff, 0.32));
    }
  }
}
