/** Tiny JSON database: enough for tens of thousands of players, written atomically. */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

export interface User { name: string; lang: 'ru' | 'en'; src: string; at: number; seen: number; friends: Record<string, [wins: number, losses: number]> }
interface Data { users: Record<string, User>; duels: number }

export class Store {
  private file: string;
  private dirty = false;
  data: Data = { users: {}, duels: 0 };

  constructor(file: string) {
    this.file = file;
    if (existsSync(file)) this.data = { ...this.data, ...JSON.parse(readFileSync(file, 'utf8')) };
    setInterval(() => this.flush(), 3000).unref();
  }
  /** Creates or refreshes a player; the traffic source is remembered only once. */
  touch(id: string, name: string, lang: string, src = ''): User {
    const now = Date.now(), u = (this.data.users[id] ??= { name, lang: 'en', src, at: now, seen: now, friends: {} });
    u.name = name; u.lang = /^(ru|uk|be|kk|ky|uz|tg|hy|az)/.test(lang) ? 'ru' : 'en'; u.seen = now;
    this.dirty = true;
    return u;
  }
  befriend(a: string, b: string) {
    const { users } = this.data;
    if (!users[a] || !users[b] || a === b) return;
    users[a].friends[b] ??= [0, 0]; users[b].friends[a] ??= [0, 0];
    this.dirty = true;
  }
  unfriend(a: string, b: string) {
    delete this.data.users[a]?.friends[b]; delete this.data.users[b]?.friends[a];
    this.dirty = true;
  }
  result(winner: string, loser: string) {
    this.data.duels++;
    const w = this.data.users[winner]?.friends[loser], l = this.data.users[loser]?.friends[winner];
    if (w) w[0]++;
    if (l) l[1]++;
    this.dirty = true;
  }
  stats() {
    const all = Object.values(this.data.users), day = Date.now() - 86400000, by = new Map<string, number>();
    for (const u of all) by.set(u.src, (by.get(u.src) ?? 0) + 1);
    return { users: all.length, fresh: all.filter((u) => u.at > day).length, active: all.filter((u) => u.seen > day).length, duels: this.data.duels, sources: [...by].sort((a, b) => b[1] - a[1]).slice(0, 30) };
  }
  flush() {
    if (!this.dirty) return;
    this.dirty = false;
    writeFileSync(this.file + '.tmp', JSON.stringify(this.data), { mode: 0o600 });
    renameSync(this.file + '.tmp', this.file);
  }
}
