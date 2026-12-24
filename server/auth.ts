import { createHmac, timingSafeEqual } from 'node:crypto';

const MAX_AGE = 72 * 3600;
export interface TgUser { id: number; first_name: string; last_name?: string; language_code?: string; username?: string; /** Signed startapp parameter. */ start?: string }

/** Validates Mini App initData: https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app */
export function verifyInit(init: string, token: string, now = Date.now() / 1000): TgUser | null {
  if (!token) return null;
  const q = new URLSearchParams(init), got = Buffer.from(q.get('hash') ?? '', 'hex');
  q.delete('hash');
  const text = [...q].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const key = createHmac('sha256', 'WebAppData').update(token).digest(), want = createHmac('sha256', key).update(text).digest();
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  if (!(now - Number(q.get('auth_date')) < MAX_AGE)) return null;
  try { const u = JSON.parse(q.get('user') ?? '') as TgUser; return Number.isSafeInteger(u.id) ? { ...u, start: q.get('start_param') ?? '' } : null; } catch { return null; }
}

/** Traffic source from a startapp parameter; duel invitations, personal links and challenges count as friends. */
export const sourceOf = (start = '') => (/^([dr]_[A-Z0-9]{6}|c_[A-Z0-9]{8})$/.test(start) ? 'friend' : /^[a-z0-9-]{1,24}$/.test(start) ? start : 'app');

export const cleanName = (s: string) => String(s).replace(/[\p{C}<>&]/gu, '').trim().slice(0, 24) || '???';
