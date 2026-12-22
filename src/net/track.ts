/**
 * Smooth playback of the rival. Samples carry the shared match clock, so network jitter only
 * changes how far behind we play, never the motion itself. Between samples the blob follows
 * its real ballistic arc; when samples are late the arc is simply continued.
 */
import type { Sample } from './protocol.ts';

const GRAVITY = 1500, MIN_DELAY = 0.05, MAX_DELAY = 0.45, MAX_AHEAD = 0.35;

export class Track {
  x = 0; y = 0; vx = 0; vy = 0; nx = 0; ny = -1; m = 0;
  /** How far behind the shared clock the rival is shown, seconds. */
  delay = 0.1;
  private buf: Sample[] = [];
  private late = 0.06;
  private clock = -1e9;

  constructor(x: number, y: number) { this.x = x; this.y = y; }

  push(list: Sample[], now: number) {
    if (!list.length) return;
    for (const s of list) {
      let i = this.buf.length;
      while (i > 0 && this.buf[i - 1][0] > s[0]) i--;
      if (i > 0 && this.buf[i - 1][0] === s[0]) this.buf[i - 1] = s; else this.buf.splice(i, 0, s);
    }
    if (this.buf.length > 80) this.buf.splice(0, this.buf.length - 80);
    // A batch is as late as its oldest sample: that one had to wait the longest.
    const lag = now - list[0][0] / 1000;
    this.late = Math.max(this.late + (lag - this.late) * 0.04, Math.min(lag, MAX_DELAY));
  }

  update(now: number, dt: number) {
    const want = Math.min(MAX_DELAY, Math.max(MIN_DELAY, this.late + 0.02)), d = want - this.delay;
    // Playback speeds up or slows down by a few percent instead of jumping.
    this.delay += Math.sign(d) * Math.min(Math.abs(d), dt * (d > 0 ? 0.3 : 0.06));
    this.clock = Math.max(this.clock, now - this.delay);
    const t = this.clock * 1000, b = this.buf;
    while (b.length > 1 && b[1][0] <= t) b.shift();
    const p = b[0], q = b[1];
    if (!p) return;
    const [pt, px, py, pvx, pvy, pnx, pny, pm] = p, e = Math.max(0, (t - pt) / 1000), stuck = pnx !== 0 || pny !== 0;
    let x: number, y: number, vx = pvx, vy = pvy;
    if (stuck) { x = px; y = py; }
    else {
      const k = Math.min(e, q ? 9 : MAX_AHEAD);
      x = px + pvx * k; y = py + pvy * k + 0.5 * GRAVITY * k * k; vy = pvy + GRAVITY * k;
    }
    if (q) {
      const T = (q[0] - pt) / 1000, u = Math.min(1, e / T), far = Math.hypot(q[1] - px, q[2] - py) > 700;
      if (far) { x = px; y = py; }
      else {
        // Spread the difference between the predicted and the real end point over the segment.
        const ex = stuck ? px : px + pvx * T, ey = stuck ? py : py + pvy * T + 0.5 * GRAVITY * T * T;
        x += (q[1] - ex) * u; y += (q[2] - ey) * u;
      }
    }
    this.x = x; this.y = y; this.vx = stuck ? 0 : vx; this.vy = stuck ? 0 : vy; this.nx = pnx; this.ny = pny; this.m = pm;
  }
}
