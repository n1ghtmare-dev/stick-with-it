import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Sample } from '../src/net/protocol.ts';
import { Track } from '../src/net/track.ts';

const G = 1500;
/** Hop: rest until 0.5 s, then a ballistic arc. */
function truth(t: number): Sample {
  if (t < 0.5) return [Math.round(t * 1000), 0, 0, 0, 0, 0, -1, 0];
  const k = t - 0.5;
  return [Math.round(t * 1000), 500 * k, -900 * k + (G * k * k) / 2, 500, -900 + G * k, 0, 0, 1];
}

/** Replays a noisy network at 60 fps; returns the worst position error and the worst velocity glitch. */
function replay(latency: (i: number) => number) {
  const net: { at: number; s: Sample[] }[] = [];
  for (let i = 0; i < 34; i++) { const t = i * 0.05; net.push({ at: t + latency(i), s: [truth(t)] }); }
  net.push({ at: 0.5 + latency(10), s: [truth(0.499), truth(0.5)] });
  const k = new Track(0, 0);
  let error = 0, glitch = 0, px = 0, py = 0, pv = 0;
  for (let f = 0; f < 96; f++) {
    const now = f / 60;
    for (const m of net) if (m.at <= now) { k.push(m.s, now); m.at = 1e9; }
    k.update(now, 1 / 60);
    const w = truth(Math.max(0, now - k.delay));
    error = Math.max(error, Math.hypot(k.x - w[1], k.y - w[2]));
    const v = Math.hypot(k.x - px, k.y - py) * 60;
    if (now - k.delay > 0.6) glitch = Math.max(glitch, Math.abs(v - pv));
    px = k.x; py = k.y; pv = v;
  }
  return { error, glitch, delay: k.delay };
}

test('a steady network replays the exact arc with little delay', () => {
  const r = replay(() => 0.03);
  assert.ok(r.error < 4, `error ${r.error}`);
  assert.ok(r.delay < 0.12, `delay ${r.delay}`);
});

test('mobile jitter does not shake the rival', () => {
  const r = replay((i) => 0.08 + ((i * 7919) % 13) / 100);
  assert.ok(r.error < 45, `error ${r.error}`);
  assert.ok(r.glitch < 420, `glitch ${r.glitch}`);
});

test('late samples continue the arc instead of freezing', () => {
  const k = new Track(0, 0);
  k.push([truth(0.6)], 0.62);
  for (let t = 0.62; t < 0.8; t += 1 / 60) k.update(t, 1 / 60);
  assert.ok(k.x > 90, `x ${k.x}`);
});

test('out-of-order batches are put back in order', () => {
  const k = new Track(0, 0);
  k.push([truth(0.7)], 0.72); k.push([truth(0.6), truth(0.65)], 0.73);
  for (let t = 0.73; t < 0.8; t += 1 / 60) k.update(t, 1 / 60);
  const w = truth(0.8 - 1 / 60 - k.delay);
  assert.ok(Math.abs(k.x - w[1]) < 25);
});
