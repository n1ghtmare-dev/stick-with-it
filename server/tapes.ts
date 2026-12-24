/** Recorded runs, one small file each. A run is kept only when playing it back gives the claimed result. */
import { mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { dailySeed } from '../src/game/climb.ts';
import { TAPE, judge, unpack } from '../src/game/tape.ts';
import type { Outcome } from '../src/game/tape.ts';

/** `c` best climb, `d20810` daily route of that day, `l4` level. */
export type Slot = string;
export const isSlot = (s: string) => /^(c|d\d{1,6}|l\d{1,2})$/.test(s);
const pause = () => new Promise<void>((ok) => setImmediate(ok));

export class Tapes {
  private dir: string;
  private have = new Set<string>();
  /** One tape is checked at a time: duels run in the same process. */
  private line: Promise<unknown> = Promise.resolve();
  private waiting = 0;

  /** Too many tapes are waiting: new ones would be turned away. */
  get full() { return this.waiting >= 20; }
  constructor(dir: string) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    for (const f of readdirSync(dir)) {
      const m = /^(\d+)-([a-f0-9]{16})-(c|d\d+|l\d+)\.txt$/.exec(f);
      if (m && +m[1] === TAPE) this.have.add(`${m[2]}-${m[3]}`);
    }
  }
  private file(name: string) { return join(this.dir, `${TAPE}-${name}.txt`); }
  has(key: string, slot: Slot) { return this.have.has(`${key}-${slot}`); }
  async read(key: string, slot: Slot): Promise<string | null> { return this.has(key, slot) ? readFile(this.file(`${key}-${slot}`), 'utf8').catch(() => null) : null; }
  async write(key: string, slot: Slot, tape: string) {
    const name = `${key}-${slot}`, file = this.file(name);
    await writeFile(file + '.tmp', tape, { mode: 0o600 }); await rename(file + '.tmp', file);
    this.have.add(name);
  }
  private remove(name: string) { this.have.delete(name); try { unlinkSync(this.file(name)); } catch { /* already gone */ } }
  drop(key: string, slot: Slot) { if (this.has(key, slot)) this.remove(`${key}-${slot}`); }
  forget(key: string) { for (const n of [...this.have]) if (n.startsWith(key + '-')) this.remove(n); }
  /** Daily routes are kept as long as their boards. */
  prune(day: number) { for (const n of [...this.have]) { const m = /-d(\d+)$/.exec(n); if (m && +m[1] < day - 7) this.remove(n); } }

  /** Plays the tape back; null when it is broken or the server is too busy. */
  check(tape: string): Promise<Outcome | null> {
    const q = unpack(tape);
    if (!q || this.full || (q.kind === 'c' && q.n && q.seed !== dailySeed(q.n))) return Promise.resolve(null);
    this.waiting++;
    const job = this.line.then(() => judge(q, pause)).catch(() => null).finally(() => { this.waiting--; });
    this.line = job;
    return job;
  }
}
