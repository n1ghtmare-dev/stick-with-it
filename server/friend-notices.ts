import type { Store } from './store.ts';

/** A live game connection doesn't mean the player saw the request.
 * The bot gets the same offers even while the app is open. */
export class FriendNotices {
  private sending = new Set<string>();
  private store: Store;
  private send: (to: string, from: string, ru: boolean) => Promise<boolean>;

  constructor(store: Store, send: FriendNotices['send']) {
    this.store = store;
    this.send = send;
  }

  async tick(linked: boolean, now = Date.now()) {
    const data = this.store.data, { users, notices } = data;
    if (!notices.length) return;
    // An answer, eviction or a newer offer invalidates even a scheduled retry.
    data.notices = notices.filter(n => users[n.to]?.asks?.[n.from] === n.at && now - n.at < 86400_000);
    if (notices.length !== data.notices.length) this.store.touched();
    if (!linked) return;
    const n = data.notices.find(q => q.next <= now && !this.sending.has(q.to));
    if (!n) return;
    this.sending.add(n.to);
    try {
      const ok = await this.send(n.to, users[n.from].name, users[n.to].lang === 'ru');
      if (ok || ++n.tries >= 3) data.notices = data.notices.filter(q => q !== n);
      else n.next = now + (n.tries === 1 ? 120_000 : 600_000);
      this.store.touched();
    } finally { this.sending.delete(n.to); }
  }
}
