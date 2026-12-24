/** Challenges: a finished climb behind a link. Without a server the game shares a plain link, as it always did. */
import { expire } from '../core/net.ts';
import { initData } from '../platform/telegram.ts';
import type { DareView } from './protocol.ts';

const auth = (): Record<string, string> => (initData() ? { Authorization: `tma ${initData()}` } : {});
const post = (path: string, body: object) => fetch(`/api/stick${path}`, { method: 'POST', keepalive: true, headers: auth(), body: JSON.stringify(body), signal: expire(8000) });

/** Puts a run behind a link; resolves with its code, or with nothing when there is no server or it does not believe the run. */
export async function sendDare(t: string): Promise<string> {
  if (!initData()) return '';
  try { const r = await post('/dare', { t }); return r.ok ? ((await r.json()) as { c?: string }).c ?? '' : ''; } catch { return ''; }
}
/** `gone`: the tower has changed since, or the run has been erased; null: no connection. */
export async function loadDare(code: string): Promise<DareView | 'gone' | null> {
  try {
    const r = await fetch(`/api/stick/dare?c=${encodeURIComponent(code)}`, { headers: auth(), signal: expire(8000) });
    return r.ok ? await r.json() as DareView : r.status === 404 || r.status === 410 ? 'gone' : null;
  } catch { return null; }
}
/** Lets the owner see whether challenges are taken at all. */
export function markDare(c: string, e: 'play' | 'beat') { if (initData()) post('/dare/mark', { c, e }).catch(() => {}); }
