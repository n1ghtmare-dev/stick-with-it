/** Small things that decide how the game feels in the hand. No DOM here, so the tests can play them through. */
import { clamp } from '../core/math.ts';

/** A pull released a blink before landing is not lost: it waits for the ground, exactly as it was. */
export class Eager {
  private x = 0; private y = 0; private p = 0; private left = 0;

  hold(x: number, y: number, p: number) { this.x = x; this.y = y; this.p = p; this.left = 0.14; }
  drop() { this.left = 0; }
  /** Called every frame; gives the launch back once, when the blob has got hold of something in time. */
  take(dt: number, ready: boolean): { x: number; y: number; p: number } | null {
    if (this.left <= 0) return null;
    this.left -= dt;
    if (!ready) return null;
    this.left = 0;
    return { x: this.x, y: this.y, p: this.p };
  }
}

const STEP = 0.35, NORMAL = 1 / 60, DOUBT = 60;
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];

/**
 * Pixels per point of the screen. Slow frames alone say nothing: a phone that saves power draws 30 of them however
 * small the picture is. So before giving up sharpness the picture is made small for a blink, and only if that helps
 * it stays softer. When all goes well for a while, sharpness is tried again, less and less often if it fails.
 */
export class Sharpness {
  readonly max: number;
  scale: number;
  /** Frame time this phone keeps however small the picture is, and seconds until this is looked at again. */
  private pace = NORMAL; private doubt = DOUBT; private looks = 0;
  private slow = 0; private good = 0; private calm = 0; private fails = 0;
  /** Frame times: the latest ones, or those of the trial. */
  private seen: number[] = [];
  /** A trial with a small picture: what to return to and how slow it was. */
  private trial: { from: number; was: number } | null = null;
  /** Seconds since the last step up, while it is still on probation. */
  private raised = -1; private climbing = false;

  constructor(max: number) { this.max = this.scale = Math.max(1, max); }

  /** Takes the time since the last frame, in seconds; returns true when the scale has changed. */
  frame(raw: number): boolean {
    // Not a frame but a pause.
    if (raw > 0.2) return false;
    const was = this.scale;
    this.seen.push(raw);
    if (this.trial) this.judge(this.trial); else this.watch(raw);
    return this.scale !== was;
  }

  private set(scale: number) { this.scale = clamp(scale, 1, this.max); this.slow = this.good = this.calm = 0; this.seen.length = 0; }

  private judge(t: { from: number; was: number }) {
    // The first frames after a change are spent on the change itself.
    if (this.seen.length < 28) return;
    const now = median(this.seen.slice(6));
    this.trial = null;
    if (now < t.was * 0.8) { this.pace = Math.min(this.pace, Math.max(NORMAL, now)); this.looks = 0; this.set(t.from - STEP); } else { this.pace = Math.max(NORMAL, now); this.set(t.from); }
    this.doubt = Math.min(300, DOUBT * 2 ** this.looks++);
  }

  private look() { this.trial = { from: this.scale, was: median(this.seen) }; this.set(1); }

  private watch(raw: number) {
    if (this.seen.length > 60) this.seen.shift();
    if (raw > this.pace * 1.29) { this.slow++; this.good = 0; this.calm = 0; } else { this.calm += raw; if (++this.good > 30) this.slow = Math.max(0, this.slow - 1); }
    // Faster than it used to be: the power saving mode is over.
    if (this.pace > NORMAL && this.seen.length >= 60 && median(this.seen) < this.pace * 0.7) { this.pace = NORMAL; this.slow = this.looks = 0; }
    if (this.pace > NORMAL && this.scale > 1 && this.raised < 0 && (this.doubt -= raw) <= 0) { this.look(); return; }
    if (this.raised >= 0) {
      this.raised += raw;
      if (this.slow > 20) { this.raised = -1; this.climbing = false; this.fails++; this.set(this.scale - STEP); return; }
      if (this.raised > 4) { this.raised = -1; this.climbing = true; this.fails = 0; }
    }
    if (this.slow > 50) {
      const was = median(this.seen);
      this.climbing = false;
      // Nothing to give up any more: this is how fast the phone is.
      if (this.scale <= 1) { this.pace = Math.max(NORMAL, was); this.set(1); } else this.look();
    } else if (this.scale < this.max && this.raised < 0 && this.calm > (this.climbing ? 2 : Math.min(300, 10 * 2 ** this.fails))) { this.set(this.scale + STEP); this.raised = 0; }
  }
}
