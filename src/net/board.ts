/** Leaderboard requests. Everything here is optional: without a connection the game simply plays on. */
import { expire } from '../core/net.ts';
import { initData } from '../platform/telegram.ts';
import type { BoardKind, BoardView, PassView, Profile } from './protocol.ts';

async function call<T>(path: string, body?: object): Promise<T | null> {
  try {
    const auth: Record<string, string> = initData() ? { Authorization: `tma ${initData()}` } : {};
    const r = await fetch(`/api/stick${path}`, { method: body ? 'POST' : 'GET', headers: auth, body: body && JSON.stringify(body), signal: expire(8000) });
    return r.ok ? await r.json() as T : null;
  } catch { return null; }
}

export const loadBoard = (kind: BoardKind, day: number, friends: boolean) => call<BoardView>(`/board?b=${kind}&day=${day}${friends ? '&f=1' : ''}`);

export const loadProfile = (k: string, lang?: 'ru' | 'en') => call<Profile>(`/profile?k=${k}${lang ? `&lang=${lang}` : ''}`);

/** Opened when the climb starts, so the server knows how long it took. A climb that goes on brings its tape: the server counts the height it has reached before. */
export const openRun = (day: number, tape = ''): Promise<string> => (initData() ? call<{ id: string }>('/run', { day, t: tape || undefined }).then((r) => r?.id ?? '') : Promise.resolve(''));

/** Sends the result; resolves with the new standing. */
export async function closeRun(run: Promise<string>, m: number, day: number, tape: string): Promise<BoardView | null> {
  const id = await run;
  return id && m > 0 ? call<BoardView>('/score', { id, m, day, t: tape }) : null;
}

/** Slots: `c` best climb, `d<day>` daily route, `l<number>` level. */
export const loadTape = (k: string, slot: string) => call<{ t: string }>(`/tape?k=${k}&s=${slot}`).then((r) => r?.t ?? '');
export const loadPasses = (n: number) => call<PassView>(`/passes?n=${n}`);
/** Shows a finished level to everyone. */
export const sendPass = (t: string) => (initData() ? call<PassView>('/pass', { t }) : Promise.resolve(null));
