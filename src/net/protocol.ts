/** Messages shared by the game client and the duel server. */
export interface Player { id: string; name: string; skin: string; hat: string }
export interface Friend { id: string; name: string; w: number; l: number; on: boolean }

/** Tick, kind (0 launch, 1 ink), direction, power. */
export type PackedInput = [tick: number, kind: number, dx: number, dy: number, p: number];
/**
 * The whole duel traffic: r round, k sender's tick, a rival inputs received so far, f index of the first
 * input in q, s own settled state for verification, l how far ahead of the rival the sender feels, m metres.
 */
export interface DuelPacket { t: 'n'; r: number; k: number; a: number; f: number; q: PackedInput[]; s: number[]; l: number; m: number }

/** Relayed between the two players as is. */
export type Relay = DuelPacket | { t: 'emo'; e: number };
export const PROTOCOL = 2;

export type ClientMsg = Relay
  | { t: 'hi'; v: number; init: string; guest: string; skin: string; hat: string; lang: 'ru' | 'en'; room?: string }
  | { t: 'create' } | { t: 'join'; code: string } | { t: 'leave' }
  | { t: 'away'; on: boolean }
  | { t: 'look'; skin: string; hat: string }
  | { t: 'decline'; code: string; late: boolean }
  | { t: 'invite'; id: string } | { t: 'unfriend'; id: string }
  | { t: 'again' } | { t: 'dead'; m: number; round: number; k: number };

export type ServerMsg = Relay
  | { t: 'me'; id: string; name: string; tg: boolean; friends: Friend[] }
  | { t: 'friends'; friends: Friend[] }
  | { t: 'room'; code: string; you: number; players: Player[] }
  | { t: 'go'; seed: number; round: number; ms: number; score: [number, number] }
  | { t: 'end'; winner: number; score: [number, number]; m: [number, number]; over: boolean }
  | { t: 'again' } | { t: 'left' }
  /** ok: the bot delivered it, live: the friend is in the game right now, busy: in the middle of a fight. */
  | { t: 'invited'; ok: boolean; live: boolean; busy: boolean }
  | { t: 'call'; code: string; from: Player } | { t: 'uncall'; code: string } | { t: 'declined'; late: boolean }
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
