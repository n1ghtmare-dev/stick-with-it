/** Pure calculations behind the dashboard. */
import type { AdminData, AdminUser } from './types.ts';

export const LEVEL_COUNT = 30;
export const finished = (u: AdminUser) => { let n = 0; for (let i = 0; i < LEVEL_COUNT; i++) n += (u.lv >> i) & 1; return n; };
export const born = (u: AdminUser) => u.days[0] ?? 0;

export interface Day { day: number; fresh: number; back: number; duels: number; minutes: number }
/** One row per day of the period, empty days included. */
export function daily(d: AdminData, period: number): Day[] {
  const log = new Map(d.log.map(([day, n, sec]) => [day, [n, sec]] as const)), rows: Day[] = [];
  for (let day = d.today - period + 1; day <= d.today; day++) {
    let fresh = 0, back = 0;
    for (const u of d.users) if (u.days.includes(day)) { if (born(u) === day) fresh++; else back++; }
    const [n, sec] = log.get(day) ?? [0, 0];
    rows.push({ day, fresh, back, duels: n, minutes: Math.round(sec / 60) });
  }
  return rows;
}

/** Share of players who came back exactly `after` days later; only those whose day has already passed count. */
export function retention(users: AdminUser[], today: number, after: number): { back: number; of: number } {
  const old = users.filter((u) => born(u) > 0 && born(u) + after < today + (after ? 0 : 1));
  return { back: old.filter((u) => u.days.includes(born(u) + after)).length, of: old.length };
}

/** How many players finished each level. */
export const funnel = (users: AdminUser[]) => Array.from({ length: LEVEL_COUNT }, (_, i) => users.reduce((n, u) => n + ((u.lv >> i) & 1), 0));

export interface Source { src: string; users: number; again: number; duelists: number; minutes: number }
export function sources(users: AdminUser[]): Source[] {
  const by = new Map<string, AdminUser[]>();
  for (const u of users) { const l = by.get(u.src) ?? []; l.push(u); by.set(u.src, l); }
  return [...by].map(([src, l]) => ({ src, users: l.length, again: l.filter((u) => u.days.length > 1).length, duelists: l.filter((u) => u.wins + u.losses > 0).length, minutes: Math.round(l.reduce((s, u) => s + u.time, 0) / l.length / 60) })).sort((a, b) => b.users - a.users);
}
