/**
 * Climbs towers with a player-like bot: it looks around, aims with an error and reacts late.
 * Shows how high a run gets, what ends it and how fast every zone is passed. Usage: node tools/climb.ts [seeds] [limit, m] [nolava|old]
 */
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { rng } from '../src/core/math.ts';
import { STEP, Sim } from '../src/game/sim.ts';
import type { Snapshot } from '../src/game/sim.ts';
import { METRE } from '../src/net/protocol.ts';
import { CLIMB_CHUNK } from '../src/game/plot.ts';
import { Lava, isGold, towerChunk, zoneAt } from '../src/game/tower.ts';
import { Streamer } from '../src/game/worldgen.ts';

export interface Run { at: string; seed: number; m: number; t: number; why: string; zones: [string, number][] }
type Shot = { wait: number; dx: number; dy: number; p: number; air: number; ax: number; ay: number };

export function run(seed: number, limit: number, lavaOn = true, skill = 1, old = false): Run {
  const s = new Sim(), r = rng(seed + 1), stream = new Streamer(s, (k) => towerChunk(+k, seed)), lava = new Lava();
  s.air = 1; s.silent = true; s.spawn(0, -30);
  let m = 0, t = 0, since = 0, stale = 0, high = 0, zone = zoneAt(0, seed).ru;
  const zones: [string, number][] = [];
  const sync = () => { const c = Math.max(0, Math.floor(-s.y / CLIMB_CHUNK)); stream.sync([c - 1, c, c + 1].filter((i) => i >= 0).map(String)); for (const p of s.picks) if (p.kind === 'power') p.off = true; };
  const world = () => {
    s.step(); t += STEP;
    if (Math.abs(s.x) > 540 && !s.at) { s.x = Math.sign(s.x) * 540; if (s.vx * s.x > 0) s.vx *= -0.65; }
    if (s.dead) return;
    m = Math.max(m, Math.floor((-20 - s.y) / METRE));
    const z = zoneAt(m, seed).ru; if (z !== zone) { zones.push([zone, t - since]); zone = z; since = t; }
    for (const b of stream.chunks) if (b.rest && b.rest === s.at) { if (!old) lava.rest(s.y); b.rest = null; }
    if (lavaOn) { if (old) lava.y = Math.min(lava.y - (72 + Math.min(250, m * 0.5)) * STEP, s.y + 1250); else if (s.launches) lava.step(STEP, s.y, m, isGold(m, seed)); if (s.y > lava.y - 12) { s.dead = true; why = 'lava'; } }
  };
  let why = 'hit';
  const aim = (x: number, y: number) => { const a = Math.atan2(y, x) + (r() - 0.5) * 0.07 / skill; return [Math.cos(a), Math.sin(a)]; };
  sync();
  while (!s.dead && m < limit && t < limit * 1.5) {
    for (let q = 0; q < 0.25 && !s.at && !s.cannon && !s.dead; q += STEP) world();
    if (s.dead) break;
    sync();
    // Looks around, then the hand moves.
    const from: Snapshot = s.save(), launches = s.launches; let best = -1e9, shot: Shot | null = null;
    const judge = (o: Shot) => {
      let air = -1, q = 0;
      for (; q < 2.4; q += STEP) {
        s.step();
        if (s.dead) return;
        if (s.at || s.cannon) break;
        if (o.air && s.charge > 0 && s.vy > -80 && air < 0) { air = q; s.launch(o.ax, o.ay, 1); }
      }
      const landed = s.at || s.cannon, v = -s.y - (landed ? 0 : 1600) - (q + o.wait) * 60 + r() * (40 + stale * 160) - (Math.abs(s.x) > 420 ? 300 : 0) - (s.y > lava.y - 150 ? 4000 : 0);
      if (v > best) { best = v; shot = { ...o }; }
    };
    if (!s.cannon && !s.at && s.charge > 0) {
      // Missed: the spare launch goes to the nearest thing to hold on to.
      for (let a = 0; a < 20; a++) for (const p of [1, 0.6]) { const w = (a / 20) * Math.PI * 2, dx = Math.cos(w), dy = Math.sin(w); s.load(from); s.launch(dx, dy, p); judge({ wait: 0, dx, dy, p, air: 0, ax: 0, ay: 0 }); }
    }
    if (s.cannon || s.at) {
      const gun = !!s.cannon;
      for (const wait of gun ? [0.4, 0.7, 1, 1.3, 1.6, 1.9, 2.2, 2.5] : [0.8, 1.2]) {
        s.load(from); for (let q = 0; q < wait && !s.dead; q += STEP) s.step();
        if (s.dead || (!s.at && !s.cannon)) continue;
        const ready = s.save();
        for (let a = 0; a < (gun ? 1 : 22); a++) for (const p of gun ? [1] : [1, 0.75, 0.5]) {
          const w = (a / 22) * Math.PI * 2, dx = Math.cos(w), dy = Math.sin(w);
          s.load(ready); if (!gun && dx * s.nx + dy * s.ny < 0.1) continue;
          s.launch(dx, dy, p); judge({ wait, dx, dy, p, air: 0, ax: 0, ay: 0 });
          if (p === 1) for (const an of [-0.5, -1.1, -1.57, -2.05, -2.65]) { s.load(ready); s.launch(dx, dy, p); judge({ wait, dx, dy, p, air: 1, ax: Math.cos(an), ay: Math.sin(an) }); }
        }
      }
    }
    s.load(from); s.launches = launches; s.settle(); for (const p of s.picks) if (p.kind === 'power') p.off = true;
    const o = shot as Shot | null;
    if (!o) { world(); continue; }
    for (let q = 0; q < o.wait && !s.dead; q += STEP) world();
    if (s.dead) break;
    const [x, y] = aim(o.dx, o.dy); s.launch(x, y, o.p);
    if (o.air) { for (let q = 0; q < 2 && !s.dead && !s.at && !s.cannon; q += STEP) { world(); if (s.charge > 0 && s.vy > -80) { const [ax, ay] = aim(o.ax, o.ay); s.launch(ax, ay, 1); break; } } }
    if (-s.y > high + 60) { high = -s.y; stale = 0; } else stale = Math.min(4, stale + 1);
  }
  zones.push([zone + (s.dead ? '†' : '…'), t - since]);
  return { at: `${Math.round(s.x)},${Math.round(s.y)} ${s.at ? `${s.at.kind} ${Math.round(s.at.x)},${Math.round(s.at.y)} n${s.nx.toFixed(1)},${s.ny.toFixed(1)}` : 'air'}`, seed, m, t, why: s.dead ? why : m >= limit ? 'top' : 'stuck', zones };
}

if (!isMainThread) { const { seeds, limit, lava, old } = workerData; for (const q of seeds) parentPort!.postMessage(run(q, limit, lava, 1, old)); }
else if (process.argv[1]?.replaceAll('\\', '/').endsWith('tools/climb.ts')) {
  const n = +(process.argv[2] ?? 24), limit = +(process.argv[3] ?? 1200), lava = process.argv[4] !== 'nolava', cores = Math.min(n, availableParallelism()), all: Run[] = [];
  for (let c = 0; c < cores; c++) new Worker(new URL(import.meta.url), { workerData: { seeds: Array.from({ length: n }, (_, i) => i + 1).filter((i) => i % cores === c), limit, lava, old: process.argv[4] === 'old' } }).on('message', (q: Run) => {
    all.push(q);
    if (all.length < n) return;
    all.sort((a, b) => a.m - b.m); const time: Record<string, number[]> = {}, end: Record<string, number> = {};
    for (const a of all) for (const [z, t] of a.zones) if (z.endsWith('†') || z.endsWith('…')) end[z] = (end[z] ?? 0) + 1; else (time[z] ??= []).push(t);
    console.log('metres', all.map((a) => a.m + (a.why === 'lava' ? 'L' : a.why === 'stuck' ? 'S' : '')).join(' '));
    for (const [z, a] of Object.entries(time)) console.log(z.padEnd(14), 'passed', a.length, 'ended', (end[z + '†'] ?? 0) + (end[z + '…'] ?? 0), 'median', a.sort((x, y) => x - y)[a.length >> 1].toFixed(1) + ' s', 'slowest', a[a.length - 1].toFixed(1));
    for (const a of all) if (a.why === 'stuck') console.log('stuck', a.seed, a.m, a.at, a.zones[a.zones.length - 1][0]);
    console.log('ended', JSON.stringify(end));
  });
}
