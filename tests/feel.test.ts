import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Eager, Sharpness } from '../src/game/feel.ts';

test('a pull released just before landing keeps its direction and strength', () => {
  const e = new Eager();
  e.hold(0.6, -0.8, 0.2);
  assert.equal(e.take(0.016, false), null, 'still in the air');
  assert.deepEqual(e.take(0.016, true), { x: 0.6, y: -0.8, p: 0.2 });
  assert.equal(e.take(0.016, true), null, 'one pull is one launch');
  // Released too early: the player has meant something else by now.
  e.hold(0, -1, 1);
  for (let t = 0; t < 0.2; t += 0.016) assert.equal(e.take(0.016, false), null);
  assert.equal(e.take(0.016, true), null);
  e.hold(0, -1, 1); e.drop();
  assert.equal(e.take(0.016, true), null, 'a new run starts clean');
});

/** Plays `sec` seconds on a phone; `ms` tells how long a frame takes at a given sharpness. */
function play(s: Sharpness, sec: number, ms: (scale: number) => number) {
  let t = 0, changes = 0, blurred = 0, slow = 0, n = 0;
  while (t < sec) {
    // A little unevenness, the same every time.
    const raw = (ms(s.scale) + ((n * 7919) % 11 - 5) * 0.12) / 1000, was = s.scale;
    s.frame(raw); t += raw; n++;
    if (s.scale !== was) changes++;
    if (s.scale < s.max) blurred += raw;
    if (raw > 0.0215) slow += raw;
  }
  return { changes, blurred, slow };
}
/** The screen shows a frame at its next refresh. */
const vsync = (ms: number, cap = 1000 / 60) => Math.max(cap, Math.ceil(ms / (1000 / 60)) * (1000 / 60));
const LOW_POWER = () => 1000 / 30, SMOOTH = () => 1000 / 60;

test('30 frames a second in the power saving mode do not blur the picture', () => {
  const s = new Sharpness(2.5), r = play(s, 60, LOW_POWER);
  assert.equal(s.scale, 2.5);
  assert.ok(r.blurred < 1.5, `one short look is enough: ${r.blurred.toFixed(1)} s`);
  // The mode is switched off, later the phone really gets slow.
  play(s, 20, SMOOTH); assert.equal(s.scale, 2.5);
  play(s, 20, (k) => vsync(5 * k * k)); assert.ok(s.scale < 2 && s.scale >= 1);
});

test('a slow phone gets a softer picture and smooth frames, without swinging back and forth', () => {
  // 60 frames a second are possible up to 1.96.
  const s = new Sharpness(2.5), gpu = (k: number) => vsync(4.3 * k * k);
  play(s, 12, gpu);
  assert.ok(Math.abs(s.scale - 1.8) < 0.01, String(s.scale));
  const r = play(s, 180, gpu);
  assert.ok(r.slow / 180 < 0.05, `slow ${r.slow.toFixed(1)} s of 180`);
  assert.ok(r.changes <= 14, `${r.changes} changes`);
});

test('sharpness comes back when the phone can afford it', () => {
  const s = new Sharpness(2.5);
  play(s, 25, (k) => vsync(14 * k * k)); assert.equal(s.scale, 1);
  play(s, 60, SMOOTH); assert.equal(s.scale, 2.5);
  // The same with the power saving mode switched on while the picture is soft.
  const q = new Sharpness(2.5);
  play(q, 25, (k) => vsync(14 * k * k)); assert.equal(q.scale, 1);
  play(q, 90, LOW_POWER); assert.equal(q.scale, 2.5);
});

test('pauses and simple screens change nothing', () => {
  const s = new Sharpness(2.5);
  for (let i = 0; i < 300; i++) s.frame(0.4);
  assert.equal(s.scale, 2.5);
  const one = new Sharpness(1), r = play(one, 30, LOW_POWER);
  assert.deepEqual([one.scale, r.changes], [1, 0]);
});

test('a verdict about the phone is not forever', () => {
  const s = new Sharpness(2.5);
  play(s, 40, LOW_POWER); assert.equal(s.scale, 2.5);
  // Power saving is off now, but at full sharpness this phone makes the same 30 frames for another reason.
  play(s, 90, (k) => vsync(4.3 * k * k)); assert.ok(s.scale < 2, String(s.scale));
  // Looking again and again must not be seen: a blink, less and less often.
  const r = play(new Sharpness(2.5), 600, LOW_POWER);
  assert.ok(r.blurred < 5, `${r.blurred.toFixed(1)} s of 600`);
});
