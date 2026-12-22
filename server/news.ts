/** Tells the owner about new players. The queue is saved with the players, so a dead link to Telegram only delays the message. */
import type { Store } from './store.ts';

export interface Newcomer { id: string; name: string; un: string; src: string; plat: string; lang: string }
export interface NewsMsg { fresh: Newcomer[]; /** Newcomers that did not fit into the message. */ more: number; users: number }

/** A crowd arrives as one message with this many names. */
const SHOWN = 15;
/** The game reports the phone type and the username a moment after the first visit. */
const SETTLE = 4000, GAP = 10_000, RETRY = 60_000;

export class News {
  private busy = false; private next = 0;
  private store: Store; private send: (m: NewsMsg) => Promise<boolean>;
  constructor(store: Store, send: (m: NewsMsg) => Promise<boolean>) { this.store = store; this.send = send; }

  /** Called every few seconds. Players leave the queue only after Telegram has accepted the message. */
  async tick(linked: boolean, now = Date.now()) {
    const { users, admin, news } = this.store.data;
    if (!linked || !admin || this.busy || now < this.next) return;
    const ids = news.filter((id) => users[id] && now - users[id].at >= SETTLE);
    if (!ids.length) return;
    this.busy = true;
    try {
      const fresh = ids.slice(0, SHOWN).map((id): Newcomer => { const u = users[id]; return { id, name: u.name, un: u.un ?? '', src: u.src, plat: u.plat ?? '', lang: u.lang }; });
      const ok = await this.send({ fresh, more: ids.length - fresh.length, users: Object.keys(users).length });
      if (ok) this.store.told(ids);
      this.next = now + (ok ? GAP : RETRY);
    } finally { this.busy = false; }
  }
}
