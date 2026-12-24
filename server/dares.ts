/** Challenges: a finished climb behind a link, one small file each. The file name holds the whole index, so a restart needs nothing else. */
import { mkdirSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { STEP } from '../src/game/sim.ts';
import { TAPE, unpack } from '../src/game/tape.ts';
import type { DareView } from '../src/net/protocol.ts';
import { newCode } from './store.ts';
import type { Store } from './store.ts';
import type { Tapes } from './tapes.ts';

/** `v` is the version of the tape: an older one cannot be played any more, but its link still deserves an honest answer. */
interface Dare { v: number; code: string; key: string; m: number; at: number }
const LIFE = 60 * 86400_000, MAX = 20;
/** The game records for almost a second more while the blob pops: real tapes end that much later than the run. */
const POP = 1.5 / STEP;

export class Dares {
  private dir: string; private store: Store; private tapes: Tapes;
  private all = new Map<string, Dare>();
  /** Players whose run is being checked. */
  private busy = new Set<string>();

  constructor(dir: string, store: Store, tapes: Tapes) {
    this.dir = dir; this.store = store; this.tapes = tapes;
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    for (const f of readdirSync(dir)) {
      const m = /^(\d+)-([A-Z0-9]{8})-([a-f0-9]{16})-(\d+)-(\d+)\.txt$/.exec(f);
      if (m) this.all.set(m[2], { v: +m[1], code: m[2], key: m[3], m: +m[4], at: +m[5] });
    }
    this.prune();
    setInterval(() => this.prune(), 3600_000).unref();
  }
  private file(d: Dare) { return join(this.dir, `${d.v}-${d.code}-${d.key}-${d.m}-${d.at}.txt`); }
  private read(d: Dare) { return readFile(this.file(d), 'utf8').catch(() => null); }
  private remove(d: Dare) { this.all.delete(d.code); try { unlinkSync(this.file(d)); } catch { /* already gone */ } }
  /** Challenges of one player, the oldest first. */
  private of(key: string) { return [...this.all.values()].filter((d) => d.key === key).sort((a, b) => a.at - b.at); }
  private find(code: string, now = Date.now()) { const d = this.all.get(code); return d && now - d.at < LIFE ? d : null; }
  prune(now = Date.now()) { for (const d of [...this.all.values()]) if (now - d.at >= LIFE) this.remove(d); }
  forget(key: string) { for (const d of this.of(key)) this.remove(d); }
  /** Telegram id of the one who has sent this challenge. */
  author(code: string): string { return this.store.byKey(this.find(code)?.key ?? ''); }

  /** Puts a finished climb behind a code; the height is what the server sees itself. Otherwise the HTTP status of the refusal. */
  async create(user: string, tape: string, now = Date.now()): Promise<string | 400 | 429> {
    const q = unpack(tape), u = this.store.data.users[user], key = this.store.keyOf(user);
    if (q?.kind !== 'c' || !u) return 400;
    if (this.busy.has(user)) return 429;
    this.busy.add(user);
    try {
      for (const d of this.of(key)) if (d.v === TAPE && this.find(d.code, now) && await this.read(d) === tape && this.all.has(d.code)) return d.code;
      if (this.tapes.full) return 429;
      const got = await this.tapes.check(tape);
      // Playback goes two steps past the end when nobody dies: such a run is not over, and its height proves nothing.
      if (!got || got.metres < 1 || got.ticks > q.end + 2 || got.ticks < q.end - POP) return 400;
      // The player may have asked to be forgotten in the meantime, and even have come back as a new one.
      if (this.store.data.users[user] !== u) return 400;
      for (const d of this.of(key).slice(0, 1 - MAX)) this.remove(d);
      let code: string;
      do code = newCode(8); while (this.all.has(code));
      const d: Dare = { v: TAPE, code, key, m: got.metres, at: now }, file = this.file(d);
      // Written in one go: nothing can come between the check above and the file.
      writeFileSync(file + '.tmp', tape, { mode: 0o600 }); renameSync(file + '.tmp', file);
      this.all.set(code, d);
      this.store.dare('made');
      return code;
    } finally { this.busy.delete(user); }
  }

  /** What a link shows, with the author's present name and look; `viewer` is empty for strangers. Otherwise the HTTP status. */
  async view(code: string, viewer: string, now = Date.now()): Promise<DareView | 404 | 410> {
    const d = this.find(code, now);
    if (!d) return 404;
    if (d.v !== TAPE) return 410;
    const t = await this.read(d), by = this.all.has(code) ? this.store.byKey(d.key) : '';
    if (!t || !by) return 404;
    if (by !== viewer) this.store.dare('open');
    return { t, m: d.m, name: this.store.data.users[by].name, look: this.store.lookOf(by), me: by === viewer };
  }
  /** The author's own attempts say nothing about the link. */
  mark(code: string, viewer: string, e: 'play' | 'beat') { const by = this.author(code); if (by && by !== viewer) this.store.dare(e); }
}
