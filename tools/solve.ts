/**
 * Level solver. Beam search over launches using the real game simulation:
 * proves that every level (and every gem) is reachable and finds a short launch count,
 * which becomes the par. Usage: node tools/solve.ts [--write | --hints] [level numbers…]
 * With --hints it stops at the first finish and saves the way as a tape for the players who are stuck.
 */
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { LEVELS, buildLevel } from '../src/game/levels.ts';
import { STEP } from '../src/game/sim.ts';
import type { Sim, Snapshot } from '../src/game/sim.ts';
import { judge, pack, shoot, toShot, unpack } from '../src/game/tape.ts';
import type { Shot } from '../src/game/tape.ts';

const ANGLES = 30, POWERS = [1, 0.72, 0.45], WAITS = [0, 0.55, 1.1, 1.65];
const MAX_FLIGHT = 3.2, MAX_DEPTH = 16, BEAM = 420;

interface Node { s: Snapshot; path: string; h: number; shots: Shot[] }
export interface Result { par: number; gems: number; nodes: number; path: string; tape?: string }

/** Runs until the blob sticks, dies or wins. */
function settle(sim: Sim, limit = MAX_FLIGHT) {
  for (let t = 0; t < limit; t += STEP) {
    sim.step();
    if (sim.dead || sim.won || sim.at || sim.cannon) return;
  }
}
const popcount = (n: number) => (n & 1) + ((n >> 1) & 1) + ((n >> 2) & 1);
function gemMask(sim: Sim) {
  let m = 0, i = 0;
  for (const p of sim.picks) if (p.kind === 'gem') { if (p.off) m |= 1 << i; i++; }
  return m;
}
function key(sim: Sim, dyn: boolean) {
  const off = sim.bodies.map((b) => (b.crumble || b.kind === 'rocket' ? +b.off : '')).join('');
  return `${Math.round(sim.x / 45)},${Math.round(sim.y / 45)},${sim.at ? sim.bodies.indexOf(sim.at) : 'c'},${dyn ? Math.round(sim.t / 0.6) % 6 : 0},${off}|${gemMask(sim)}`;
}

export function solve(level: number, quick = false): Result {
  const sim = buildLevel(level).sim;
  sim.silent = true;
  const dyn = sim.lasers.length + sim.hazards.length + sim.cannons.length > 0
    || sim.bodies.some((b) => b.move || b.spin || b.swing || b.kind === 'rocket' || b.crumble);
  settle(sim);
  if (!sim.at) return { par: 0, gems: 0, nodes: 0, path: 'spawn failed' };
  const goal = sim.goal!;
  let layer: Node[] = [{ s: sim.save(), path: '', h: 0, shots: [] }];
  const t0 = sim.t, now = () => Math.round((sim.t - t0) / STEP);
  let tape = '';
  const seen = new Set<string>();
  let par = 0, all = 0, nodes = 0, path = '';

  for (let depth = 1; depth <= MAX_DEPTH && layer.length; depth++) {
    const next: Node[] = [];
    const finish = (extra: number, line: string, shots: Shot[]) => {
      if (sim.won) {
        all |= gemMask(sim);
        if (!par || depth + extra < par) { par = depth + extra; path = line; tape = pack({ kind: 'l', n: level, seed: 0, end: now(), shots }); }
        return;
      }
      if (sim.dead || (!sim.at && !sim.cannon)) return;
      const k = key(sim, dyn);
      if (seen.has(k)) return;
      seen.add(k);
      next.push({ s: sim.save(), path: line, shots, h: Math.hypot(sim.x - goal.x, sim.y - goal.y) - 420 * popcount(gemMask(sim)) });
    };
    for (const node of layer) {
      if (quick && par) break;
      for (const wait of dyn ? WAITS : [0]) {
        sim.load(node.s); sim.settle();
        for (let t = 0; t < wait && !sim.dead; t += STEP) sim.step();
        if (sim.dead || (!sim.at && !sim.cannon)) continue;
        const from = sim.save(), fires = !!sim.cannon;
        for (let a = 0; a < (fires ? 1 : ANGLES); a++)
          for (const pw of fires ? [1] : POWERS) {
            sim.load(from); sim.settle();
            const ang = (a / ANGLES) * Math.PI * 2, dx = Math.cos(ang), dy = Math.sin(ang);
            if (!fires && dx * sim.nx + dy * sim.ny < 0.1) continue;
            nodes++;
            const one = [...node.shots, toShot(dx, dy, pw, now())];
            shoot(sim, one[one.length - 1]);
            const branches: Snapshot[] = [];
            let had = 0;
            for (let t = 0; t < MAX_FLIGHT; t += STEP) {
              sim.step();
              if (sim.dead || sim.won || sim.at || sim.cannon) break;
              if (sim.charge > 0 && !had) had = t + 1e-6;
              if (had && branches.length < 3 && t - had >= branches.length * 0.18) branches.push(sim.save());
            }
            const line = `${node.path} ${fires ? 'fire' : Math.round((ang * 180) / Math.PI) + 'deg'}x${pw}${wait ? `+${wait}s` : ''}`;
            finish(0, line, one);
            for (const br of branches)
              for (let q = 0; q < 16; q++) {
                sim.load(br); sim.settle();
                const an = (q / 16) * Math.PI * 2;
                const two = [...one, toShot(Math.cos(an), Math.sin(an), 1, now())];
                shoot(sim, two[two.length - 1]);
                nodes++;
                settle(sim);
                finish(1, `${line} [air ${Math.round((an * 180) / Math.PI)}deg]`, two);
              }
          }
      }
    }
    if (par && (quick || all === 7 || depth > par + 5)) break;
    next.sort((p, q) => p.h - q.h);
    // Keep the best plus an even sample of the rest, so detours for gems survive.
    const rest = next.slice(BEAM / 2), stride = Math.max(1, Math.floor(rest.length / (BEAM / 2)));
    layer = [...next.slice(0, BEAM / 2), ...rest.filter((_, i) => i % stride === 0)].slice(0, BEAM);
  }
  return { par, gems: all, nodes, path, tape };
}

if (!isMainThread) parentPort!.postMessage(solve(workerData.i, workerData.quick));
else if (process.argv[1]?.endsWith('solve.ts')) {
  const hints = process.argv.includes('--hints'), only = process.argv.slice(2).filter((a) => /^\d+$/.test(a)).map((a) => +a - 1);
  const queue = only.length ? only : [...LEVELS.keys()], results: Result[] = [];
  const run = (i: number) => new Promise<void>((ok, fail) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { i, quick: hints } });
    w.once('message', (r: Result) => { results[i] = r; ok(); });
    w.once('error', fail);
  });
  const todo = [...queue];
  await Promise.all(Array.from({ length: Math.min(availableParallelism(), todo.length) }, async () => { for (let i = todo.shift(); i !== undefined; i = todo.shift()) await run(i); }));
  if (hints) {
    const list: string[] = [];
    for (const i of queue) {
      const r = results[i], q = r.tape ? await judge(unpack(r.tape)!) : null;
      console.log(`${q?.won ? 'OK  ' : 'FAIL'} ${String(i + 1).padStart(2)} launches=${q?.launches} ticks=${q?.ticks} ${r.path}`);
      list[i] = q?.won ? r.tape! : '';
    }
    if (!only.length) writeFileSync(new URL('../src/game/hints.ts', import.meta.url), `/** Generated by \`npm run solve -- --hints\`: a way through every level for those who are stuck. */\nexport const HINTS = [\n${list.map((t) => `  '${t}',`).join('\n')}\n];\n`);
    process.exit(list.every(Boolean) ? 0 : 1);
  }
  let bad = 0;
  for (const i of queue) {
    const r = results[i], ok = r.par > 0 && r.gems === 7;
    if (!ok) bad++;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${String(i + 1).padStart(2)} ${LEVELS[i].en.padEnd(20)} par=${r.par} gems=${r.gems.toString(2).padStart(3, '0')} sims=${r.nodes} ${r.path}`);
  }
  if (process.argv.includes('--write') && !only.length && !bad)
    writeFileSync(new URL('../src/game/pars.ts', import.meta.url), `/** Generated by \`npm run solve -- --write\`: launch counts found by the solver. */
export const PARS = ${JSON.stringify(results.map((r) => r.par))};
`);
  process.exitCode = bad ? 1 : 0;
}
