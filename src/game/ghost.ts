/** A friend's climb next to the player's own: the same tower once more, driven by a tape. Free of browser code, so tests can run it. */
import type { Climb } from './climb.ts';
import { climbOf, shoot } from './tape.ts';
import type { Tape } from './tape.ts';

/** Steps left before the friend's first launch: a second and a half to look around together. */
export const LEAD = 180;

/** Its own world: nothing collides, and platforms swing in the same phase as the player's while both are stepped tick for tick. */
export class Ghost {
  readonly climb: Climb;
  tick = 0;
  /** Popped, or the tape is over: it stays where it is and costs nothing. */
  done = false;
  private tape: Tape; private next = 0;

  constructor(q: Tape) { this.tape = q; this.climb = climbOf(q); }

  /** One step, exactly as `judge` does it. */
  step() {
    if (this.done) return;
    const s = this.climb.sim, { shots, end } = this.tape;
    while (shots[this.next]?.t === this.tick) shoot(s, shots[this.next++]);
    this.climb.step(); this.tick++;
    s.events.length = 0;
    this.done = s.dead || this.tick > end + 2;
  }
}

/** Runs both worlds up to the moment before the friend's first launch. Returns the step the player starts at: the own tape counts from zero. */
export function headStart(q: Tape, c: Climb, g: Ghost | null): number {
  const n = Math.max(0, (q.shots[0]?.t ?? 0) - LEAD);
  for (let i = 0; i < n; i++) { c.step(); c.sim.events.length = 0; g?.step(); }
  return n;
}
