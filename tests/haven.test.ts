import assert from 'node:assert/strict';
import { test } from 'node:test';
import { revive, steady, worth } from '../src/game/haven.ts';
import { R, STEP, Sim } from '../src/game/sim.ts';
import { freeChunk } from '../src/game/worldgen.ts';

const around = (cx: number, cy: number) => {
  const s = new Sim(); s.air = 1;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const b = freeChunk(cx + i, cy + j, new Set()).sim;
    s.bodies.push(...b.bodies); s.hazards.push(...b.hazards); s.wells.push(...b.wells);
  }
  return s;
};
/** Nobody touches the screen: how the blob is after `t` seconds. */
const idle = (s: Sim, t: number) => { for (let k = 0; k < t / STEP && !s.dead; k++) { s.step(STEP); s.events.length = 0; } };

test('open world: the blob comes back holding on to something and can jump, wherever it was', () => {
  let places = 0, kept = 0;
  for (let cx = -8; cx <= 8; cx += 4) for (let cy = -8; cy <= 8; cy += 4) {
    const s = around(cx, cy);
    for (const b of s.bodies) {
      if (!steady(b) || Math.abs(b.x - cx * 1560) > 780 || Math.abs(b.y - cy * 1560) > 780) continue;
      for (let i = 0; i < b.n; i += 3) {
        const j = (i + 1) % b.n, ex = b.pts[j * 2] - b.pts[i * 2], ey = b.pts[j * 2 + 1] - b.pts[i * 2 + 1], l = Math.hypot(ex, ey);
        const lx = (b.pts[i * 2] + b.pts[j * 2]) / 2 + (ey / l) * R, ly = (b.pts[i * 2 + 1] + b.pts[j * 2 + 1]) / 2 - (ex / l) * R;
        // Rounded the way the save file keeps it; sides, undersides and spikes included.
        const p = { x: Math.round(b.x + lx * b.ca - ly * b.sa), y: Math.round(b.y + lx * b.sa + ly * b.ca) }, where = `${p.x} ${p.y}`;
        s.t = places * 0.37; places++;
        const q = revive(s, p);
        assert.ok(q && s.at && s.canLaunch(), `nothing to hold on to at ${where}`);
        if (Math.hypot(q.x - p.x, q.y - p.y) < 30) kept++;
        idle(s, 1.5);
        assert.ok(!s.dead && s.at, `lost by itself at ${where}`);
        assert.ok(s.launch(s.nx, s.ny, 0.6), where);
        const c = revive(s, p, true);
        assert.ok(c && s.ny < -0.89, `no calm place near ${where}`);
        if (i % 9 === 0) { idle(s, 6); assert.ok(!s.dead && s.at, `calm place kills near ${where}`); }
      }
    }
  }
  assert.ok(places > 900 && kept / places > 0.7, `${kept} of ${places} kept`);
});

test('open world: a place over spikes is not remembered', () => {
  const s = around(6, 0);
  let bad = 0;
  for (const b of s.bodies) for (let i = 0; i < b.n; i++) {
    if (b.mats[i] !== 3 || b.mats[(i + 1) % b.n] === 3 || !steady(b)) continue;
    const k = (i + 1) % b.n, x = b.pts[k * 2], y = b.pts[k * 2 + 1];
    s.spawn(b.x + x * b.ca - y * b.sa, b.y + x * b.sa + y * b.ca); s.hold(b, 0, -1); bad++;
    assert.ok(!worth(s));
  }
  assert.ok(bad > 0);
});
