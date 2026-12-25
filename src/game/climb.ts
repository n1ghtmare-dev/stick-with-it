/** Rules of the climb on top of the simulation: lava, powers, zones. Fixed steps only, so a run can be played back exactly. */
import { clamp } from '../core/math.ts';
import { METRE } from '../net/protocol.ts';
import type { Builder } from './builder.ts';
import { CLIMB_CHUNK } from './plot.ts';
import { STEP, Sim } from './sim.ts';
import type { EventType } from './sim.ts';
import { Lava, POWERS, TWISTS, ZONE, isGold, rulesOf, towerChunk } from './tower.ts';
import type { PowerId } from './tower.ts';
import { Streamer } from './worldgen.ts';

export const dailySeed = (day: number) => day * 7919 + 3;

export class Climb {
  readonly sim = new Sim();
  readonly lava = new Lava();
  readonly stream: Streamer;
  readonly day: number; readonly seed: number;
  /** Twist of the daily route, -1 for a free climb. */
  readonly twist: number;
  /** Rules of the tower, see RULES: a recorded run is played back under its own. */
  readonly rules: number;
  metres = 0; zone = 0; tick = 0;
  private until: Partial<Record<PowerId, number>> = {};
  private rocket: boolean;

  /** `day` is 0 for a free climb. */
  constructor(day: number, seed: number, onMake: (b: Builder) => void = () => {}, onDrop: (b: Builder) => void = () => {}, rules = rulesOf(day)) {
    const s = this.sim;
    this.day = day; this.seed = seed; this.rules = rules; this.twist = day ? day % TWISTS.length : -1;
    s.air = 1;
    if (this.twist === 0) s.gravity = 1080;
    if (this.twist === 3) s.shield = 1;
    this.rocket = this.twist === 2;
    this.stream = new Streamer(s, (k) => { const c = towerChunk(+k, seed, rules); onMake(c); return c; });
    this.stream.onDrop = onDrop;
    this.stream.sync(['0', '1']);
    s.spawn(0, -30);
  }

  private tell(type: EventType) { const s = this.sim; s.events.push({ type, x: s.x, y: s.y, nx: 0, ny: -1, v: 0 }); }
  private on(id: PowerId) { return (this.until[id] ?? 0) > this.metres; }
  get double() { return this.twist === 1 || this.on('double'); }

  /** One step of the world. The caller empties `sim.events` afterwards. */
  step() {
    const s = this.sim, { lava } = this;
    // The first launch of a rocket day goes straight up.
    if (this.rocket && s.launches > 0) { this.rocket = false; this.blast(); }
    s.step(); this.tick++;
    for (let i = 0, n = s.events.length; i < n; i++) {
      const e = s.events[i];
      if (e.type === 'gem' && this.double) s.gems++;
      else if (e.type === 'power') this.take(POWERS[e.id ?? 0].id);
    }
    if (s.dead) return;
    this.metres = Math.max(this.metres, Math.floor((-20 - s.y) / METRE));
    const c = Math.max(0, Math.floor(-s.y / CLIMB_CHUNK)), z = Math.floor(this.metres / ZONE);
    this.stream.sync([c - 1, c, c + 1].filter((i) => i >= 0).map(String));
    if (this.rules > 0 && (s.shield > 1 || this.twist === 1)) this.swap();
    if (z > this.zone) { this.zone = z; this.tell('zone'); }
    for (const b of this.stream.chunks) if (b.rest && b.rest === s.at) { b.rest = null; lava.rest(s.y); this.tell('rest'); }
    if (s.launches > 0 && s.boost <= 0) {
      const was = lava.frozen;
      if (lava.step(STEP, s.y, this.metres, isGold(this.metres, this.seed, this.rules))) this.tell('erupt');
      if (was > 0 && lava.frozen <= 0) this.tell('thaw');
    }
    if (s.boost <= 0 && s.y > lava.y - 12) {
      if (s.shield > 0) {
        // The shield throws the blob out of the lava, high enough to catch hold of something.
        s.shield--; s.guard = 1.4; s.at = s.cannon = null; s.y = s.oy = lava.y - 20; s.vy = -1500; s.vx *= 0.3; s.charge = s.air + 1; s.airT = 0;
        this.tell('saved');
      } else { s.dead = true; s.at = s.cannon = null; this.tell('die'); return; }
    }
    s.air = this.on('wings') ? 2 : 1;
    if (this.on('magnet')) for (const p of s.picks) if (p.kind === 'gem' && !p.off) {
      const dx = s.x - p.x, dy = s.y - p.y, d = Math.sqrt(dx * dx + dy * dy);
      if (d < 380 && d > 1) { const v = Math.min(d, (500 + (380 - d) * 3) * STEP); p.x += (dx / d) * v; p.y += (dy / d) * v; }
    }
    if (Math.abs(s.x) > 540 && !s.at) { s.x = clamp(s.x, -540, 540); if (s.vx * s.x > 0) s.vx *= -0.65; }
  }

  /** Taking it would change nothing: no room for a third shield, and drops are doubled the whole day already. */
  private idle(k: number) { const { id } = POWERS[k]; return id === 'shield' ? this.sim.shield > 1 : id === 'double' && this.twist === 1; }
  /** Puts another power in the place of an idle one, never the same as its neighbour. Since rule 2 never a shield: those are counted. */
  private swap() {
    const { picks } = this.sim, n = POWERS.length;
    for (const p of picks) if (p.kind === 'power' && !p.off && this.idle(p.power!)) {
      const pair = picks.find((q) => q !== p && q.kind === 'power' && q.y === p.y)?.power;
      let k = (p.power! + 1 + (Math.round(-p.y) % (n - 1))) % n;
      while (k === pair || this.idle(k) || (this.rules > 1 && POWERS[k].id === 'shield')) k = (k + 1) % n;
      p.power = k;
    }
  }
  private blast() { this.sim.boost = 1.25; this.tell('blast'); }
  private take(id: PowerId) {
    const s = this.sim, { lava } = this;
    if (id === 'shield') s.shield = Math.min(2, s.shield + 1);
    else if (id === 'freeze') { lava.frozen = 9; lava.warn = lava.rage = 0; }
    else if (id === 'boost') this.blast();
    else this.until[id] = this.metres + POWERS.find((q) => q.id === id)!.span;
  }
  /** Powers in use: metres (seconds for ice, hits for the shield) that are left. */
  powers(): { id: PowerId; left: number }[] {
    const now: { id: PowerId; left: number }[] = [], s = this.sim;
    if (s.shield) now.push({ id: 'shield', left: s.shield });
    if (this.lava.frozen > 0) now.push({ id: 'freeze', left: Math.ceil(this.lava.frozen) });
    for (const id of ['wings', 'magnet', 'double'] as const) if (this.on(id)) now.push({ id, left: this.until[id]! - this.metres });
    return now;
  }
}
