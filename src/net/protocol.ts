/** Messages shared by the game client and the duel server. */
export interface Player { id: string; name: string; skin: string; hat: string }
export interface Friend { id: string; name: string; w: number; l: number; on: boolean }

/** Motion sample: match time in ms, position, velocity, contact normal (0, 0 in flight), metres. */
export type Sample = [t: number, x: number, y: number, vx: number, vy: number, nx: number, ny: number, m: number];

/** Relayed between the two players as is. */
export type Relay = { t: 'm'; r: number; s: Sample[] } | { t: 'hit'; x: number; y: number } | { t: 'ink' } | { t: 'emo'; e: number };

export type ClientMsg = Relay
  | { t: 'hi'; init: string; guest: string; skin: string; hat: string; lang: 'ru' | 'en'; room?: string }
  | { t: 'create' } | { t: 'join'; code: string } | { t: 'leave' }
  | { t: 'invite'; id: string } | { t: 'unfriend'; id: string }
  | { t: 'again' } | { t: 'dead'; m: number; round: number };

export type ServerMsg = Relay
  | { t: 'me'; id: string; name: string; tg: boolean; friends: Friend[] }
  | { t: 'friends'; friends: Friend[] }
  | { t: 'room'; code: string; you: number; players: Player[] }
  | { t: 'go'; seed: number; round: number; ms: number; score: [number, number] }
  | { t: 'end'; winner: number; score: [number, number]; m: [number, number]; over: boolean }
  | { t: 'again' } | { t: 'left' } | { t: 'invited'; ok: boolean }
  | { t: 'err'; e: 'full' | 'gone' | 'auth' | 'wait' };

/** Leaderboards: daily route, best climb, duels won. Telegram ids never leave the server. */
export type BoardKind = 'day' | 'climb' | 'duel';
export interface BoardRow { n: number; name: string; v: number; me: boolean; fr: boolean }
export interface BoardView { top: BoardRow[]; me: BoardRow | null; total: number }

export const COUNTDOWN = 3400;
/** Rounds needed to win a match. */
export const WINS = 2;
/** Goo level by round time in seconds: identical on both phones without any traffic. */
export function duelGoo(t: number) {
  const s = Math.max(0, t), k = Math.min(s, 80);
  return 620 - (75 * k + 1.7 * k * k + (s - k) * 347);
}
