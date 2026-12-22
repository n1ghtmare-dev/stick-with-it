import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rng } from '../src/core/math.ts';
import { DuelSim, KNOCK } from '../src/game/duel.ts';
import type { Fighter } from '../src/game/duel.ts';
import type { DuelPacket } from '../src/net/protocol.ts';

type Pair = [DuelSim, DuelSim];
const state = (d: DuelSim) => d.f.map((p) => [p.x, p.y, p.vx, p.vy, p.charge, p.gems, p.metres, p.dead, p.deadAt, p.spent]);

/** Two phones and a bad network between them. Returns both worlds after everything has been delivered. */
function match(seed: number, o: { delay: number; jitter: number; loss: number; skew: number; ticks: number }) {
  const r = rng(seed), d: Pair = [new DuelSim(seed, 0, 500), new DuelSim(seed, 1, 500)], air: { at: number; to: number; m: DuelPacket }[] = [];
  let hits = 0;
  const think = (me: DuelSim) => {
    const p = me.f[me.side], q = me.f[1 - me.side];
    if (p.dead || me.tick < me.go) return;
    if (r() < (p.at ? 0.05 : p.charge > 0 && p.vy > 100 ? 0.03 : 0)) {
      // Half of the shots go for the rival, half for the sky.
      const a = r() < 0.5 ? Math.atan2(q.y - p.y - 60, q.x - p.x) : -Math.PI / 2 + (r() - 0.5) * 1.4;
      me.input(0, Math.cos(a), Math.sin(a), 0.4 + r() * 0.6);
    }
    if (me.ammo() >= 4 && r() < 0.05) me.input(1);
  };
  for (let t = 0; t < o.ticks; t++) {
    for (const i of [0, 1]) {
      const me = d[i];
      me.advance(t + (i ? o.skew : 0));
      think(me);
      if (t % 9 === i) { const m = structuredClone(me.packet(1, 0)); if (r() >= o.loss) air.push({ at: t + o.delay + r() * o.jitter, to: 1 - i, m }); }
      for (const e of me.out.splice(0)) if (e.type === 'clash') hits++;
    }
    for (let k = air.length - 1; k >= 0; k--) if (air[k].at <= t) { const [q] = air.splice(k, 1); d[q.to].receive(q.m); }
  }
  const end = o.ticks + o.skew;
  for (let n = 0; n < 3; n++) { d.forEach((q) => q.advance(end)); d[0].receive(structuredClone(d[1].packet(1, 0))); d[1].receive(structuredClone(d[0].packet(1, 0))); }
  return { d, hits };
}

test('both phones end up in bit-identical worlds', () => {
  let hits = 0, rewinds = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const { d, hits: h } = match(seed, { delay: 5 + (seed % 5) * 6, jitter: 20, loss: 0.1, skew: seed % 7, ticks: 1500 });
    assert.deepEqual(state(d[0]), state(d[1]), `seed ${seed}`);
    assert.equal(d[0].stats.fixes + d[1].stats.fixes, 0, `seed ${seed}: no corrections needed`);
    hits += h; rewinds += d[0].stats.rewinds;
  }
  assert.ok(hits > 40, `hits ${hits}`);
  assert.ok(rewinds > 100, `rewinds ${rewinds}`);
});

test('a rewind is cheap', () => {
  const t = performance.now(), { d } = match(5, { delay: 24, jitter: 12, loss: 0, skew: 0, ticks: 2400 });
  const steps = 4800 + d[0].stats.replayed + d[1].stats.replayed;
  assert.ok((performance.now() - t) / steps < 0.25, 'ms per tick');
});

test('a world knocked out of sync heals itself', () => {
  const d: Pair = [new DuelSim(9, 0, 100), new DuelSim(9, 1, 100)];
  const swap = () => { const a = structuredClone(d[0].packet(1, 0)), b = structuredClone(d[1].packet(1, 0)); d[0].receive(b); d[1].receive(a); };
  for (let t = 0; t < 200; t += 8) { d.forEach((q) => q.advance(t)); swap(); }
  d[1].f[0].x += 45;
  for (let t = 200; t < 420; t += 8) { d.forEach((q) => q.advance(t)); swap(); }
  assert.ok(d[1].stats.fixes > 0);
  assert.ok(Math.abs(d[0].f[0].x - d[1].f[0].x) < 0.01);
});

/* ───────────── collision rules ───────────── */

function arena() {
  const d = new DuelSim(3, 0, 1200);
  d.advance(d.go);
  assert.ok(d.f[0].at && d.f[1].at, 'both start on the island');
  d.out.length = 0;
  // Only the first island: nothing may get in the way of a staged hit.
  d.sim.bodies = [d.sim.bodies[0]]; d.sim.picks = [];
  return d;
}
const fly = (p: Fighter, x: number, y: number, vx: number, vy: number) => { Object.assign(p, { x, y, vx, vy, at: null, lock: 0, lastBody: null }); };
const types = (d: DuelSim) => d.out.map((e) => e.type).filter((t) => t === 'clash' || t === 'bump');

test('a fast hit knocks the rival off, along the ground too, and the attacker keeps the spot', () => {
  const d = arena(), [a, b] = d.f;
  fly(a, b.x - 90, b.y - 8, 900, -40);
  d.advance(d.tick + 12);
  assert.deepEqual(types(d), ['clash']);
  assert.equal(b.at, null);
  assert.ok(b.vx > 300 && b.vy < 0, 'thrown away and up, not into the floor');
  assert.ok(b.charge >= 1, 'has a chance to recover');
  assert.ok(Math.abs(a.vx) < 200, 'billiard stop');
});

test('a hit from above squeezes the rival out sideways', () => {
  const d = arena(), [a, b] = d.f;
  fly(a, b.x - 6, b.y - 80, 60, 900);
  d.advance(d.tick + 10);
  assert.deepEqual(types(d), ['clash']);
  assert.ok(!b.at && Math.abs(b.vx) > 300);
});

test('a slow touch only bumps, and nobody passes through', () => {
  const d = arena(), [a, b] = d.f;
  fly(a, b.x - 60, b.y - 6, KNOCK * 0.6, -60);
  d.advance(d.tick + 14);
  assert.deepEqual(types(d), ['bump']);
  assert.ok(b.at, 'still holding on');
  assert.ok(a.x < b.x - 20);
});

test('a knocked blob cannot be juggled', () => {
  const d = arena(), [a, b] = d.f;
  fly(a, b.x - 90, b.y - 8, 900, -40);
  d.advance(d.tick + 12);
  const { vx } = b;
  fly(a, b.x - 60, b.y, vx + 900, b.vy);
  b.at = d.sim.bodies[0];
  d.advance(d.tick + 11);
  assert.equal(types(d).filter((t) => t === 'clash').length, 1);
});

test('in the air equal blobs trade speed', () => {
  const d = arena(), [a, b] = d.f;
  fly(a, -80, -500, 500, 0); fly(b, 80, -500, -300, 0);
  d.advance(d.tick + 26);
  assert.deepEqual(types(d), ['clash']);
  assert.ok(Math.abs(a.vx + 300) < 1 && Math.abs(b.vx - 500) < 1, `${a.vx} ${b.vx}`);
});
