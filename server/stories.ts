/** Short-lived story pictures. Telegram downloads one right after upload, so memory is enough. */
import { randomBytes } from 'node:crypto';

const TTL = 3600_000, MAX = 120, PER_MINUTE = 5;

export class Stories {
  private items = new Map<string, { img: Buffer; at: number; user: string }>();
  private recent = new Map<string, number[]>();

  constructor() { setInterval(() => this.sweep(), 300_000).unref(); }
  /** Pictures really disappear within the promised hour, even if nobody uploads a new one. */
  sweep(now = Date.now()) { for (const [k, v] of this.items) if (now - v.at > TTL - 300_000) this.items.delete(k); }
  forget(user: string) { for (const [k, v] of this.items) if (v.user === user) this.items.delete(k); this.recent.delete(user); }

  /** Returns the picture id, or an empty string when the player uploads too often. */
  add(user: string, img: Buffer, now = Date.now()): string {
    if (img.length < 4 || img[0] !== 0xff || img[1] !== 0xd8 || img[2] !== 0xff) throw new Error('not a jpeg');
    for (const [k, v] of this.recent) if (now - v[v.length - 1] > 60000) this.recent.delete(k);
    const times = (this.recent.get(user) ?? []).filter((t) => now - t < 60000);
    if (times.length >= PER_MINUTE) return '';
    this.recent.set(user, [...times, now]);
    for (const [k, v] of this.items) if (now - v.at > TTL || this.items.size >= MAX) this.items.delete(k); else break;
    const id = randomBytes(12).toString('hex');
    this.items.set(id, { img, at: now, user });
    return id;
  }
  get(id: string, now = Date.now()): Buffer | null {
    const v = this.items.get(id);
    return v && now - v.at <= TTL ? v.img : null;
  }
}
