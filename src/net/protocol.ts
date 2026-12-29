/** Messages shared by the game client and the duel server. */
export type Style = 'swift' | 'precise' | 'ink' | 'bold';
export interface Player { /** Empty for a random rival: Telegram ids are shown to friends only. */ id: string; /** Opaque profile key for viewing the rival's profile. */ k?: string; name: string; skin: string; hat: string; trail?: string; cups?: number; /** Signed in with Telegram, so may become a friend. */ tg?: boolean;
  bot?: { style: Style; vs: [number, number] };
}
export const BOT_WIN = 12, BOT_LOSS = 4;
/** What a blob wears. */
export type Look = [skin: string, hat: string, trail: string];
export interface Friend { /** Opaque key of the profile. */ k?: string; look?: Look; id: string; name: string; w: number; l: number; on: boolean; cups?: number }
/** Someone wants to be friends; `k` is an opaque key for the answer. */
export interface Ask { look?: Look; k: string; name: string; cups: number }
/** Invitations into the game: own link code, who invited the player, whom the player has invited. */
export interface Refs { code: string; by: string; byLook?: Look; list: { k: string; name: string; ok: boolean; look?: Look }[] }

/** Tick, kind (0 launch, 1 ink), direction, power. */
export type PackedInput = [tick: number, kind: number, dx: number, dy: number, p: number];
/**
 * The whole duel traffic: r round, k sender's tick, a rival inputs received so far, f index of the first
 * input in q, s own settled state for verification, l how far ahead of the rival the sender feels, m metres.
 */
export interface DuelPacket { t: 'n'; r: number; k: number; a: number; f: number; q: PackedInput[]; s: number[]; l: number; m: number }

/** Relayed between the two players as is. */
export type Relay = DuelPacket | { t: 'emo'; e: number };
export const PROTOCOL = 4;

export type ClientMsg = Relay
  | { t: 'hi'; v: number; init: string; guest: string; skin: string; hat: string; trail: string; lang: 'ru' | 'en'; room?: string }
  | { t: 'create' } | { t: 'join'; code: string } | { t: 'leave' }
  | { t: 'away'; on: boolean }
  | { t: 'look'; skin: string; hat: string; trail: string }
  /** Look for a random rival, or stop looking. */
  | { t: 'seek'; on: boolean; bots?: boolean }
  /** Offer friendship to the last rival; answer someone's offer; let the bot call when somebody looks for a fight. */
  | { t: 'pal'; /** Profile key; the last rival when absent. */ k?: string } | { t: 'answer'; k: string; yes: boolean } | { t: 'bell'; on: boolean }
  | { t: 'decline'; code: string; late: boolean }
  | { t: 'invite'; id: string } | { t: 'unfriend'; id: string }
  | { t: 'again' } | { t: 'dead'; m: number; round: number; k: number };

export type ServerMsg = Relay
  | { t: 'me'; id: string; name: string; tg: boolean; friends: Friend[]; asks: Ask[]; cups: number; peak: number; bell: boolean; refs: Refs; /** Prize places in the weekly league. */ won?: Won[] }
  | { t: 'friends'; friends: Friend[]; asks: Ask[] }
  /** rnd: a random rival; fr: already friends. */
  | { t: 'room'; code: string; you: number; players: Player[]; rnd?: boolean; fr?: boolean }
  /** How many others are looking for a fight right now. */
  | { t: 'seek'; n: number }
  /** sent: the offer is on its way, both: friends now, wants: the rival offers friendship. */
  | { t: 'pal'; s: 'sent' | 'both' | 'wants'; name: string; /** False for a request unrelated to the current duel. */ rival?: boolean }
  | { t: 'go'; seed: number; round: number; ms: number; score: [number, number] }
  | { t: 'end'; winner: number; score: [number, number]; m: [number, number]; over: boolean; /** The rival has walked out, or their connection never came back. */ quit?: 'left' | 'lost'; /** Random duels: cups after the match and the change, by seat. */ cups?: [number, number]; diff?: [number, number] }
  | { t: 'again' } | { t: 'left' }
  /** ok: the bot delivered it, live: the friend is in the game right now, busy: in the middle of a fight. */
  | { t: 'invited'; ok: boolean; live: boolean; busy: boolean }
  | { t: 'call'; code: string; from: Player } | { t: 'uncall'; code: string } | { t: 'declined'; late: boolean }
  | { t: 'err'; e: 'full' | 'gone' | 'auth' | 'wait' };

/** A prize place: number of the week, place 1..3, metres of the whole week. */
export interface Won { w: number; n: number; v: number }
/** What the weekly board shows around the table. */
export interface LeagueView { week: number; /** When it closes, ms. */ ends: number; /** The week before is still being counted. */ wait?: boolean; /** Winners of the last closed week. */ past: { k: string; name: string; look: Look; v: number }[]; /** Own prize places. */ won: Won[] }

/** Leaderboards: daily route, weekly league, best climb, cups of random duels. Telegram ids never leave the server. */
export type BoardKind = 'day' | 'week' | 'climb' | 'rank';
export interface BoardRow { /** Opaque key of the profile. */ k?: string; look?: Look; n: number; name: string; v: number; me: boolean; fr: boolean; /** The run can be watched. */ tp?: boolean; /** Weekly league: days with a result. */ days?: number }
export interface BoardView { top: BoardRow[]; me: BoardRow | null; total: number; league?: LeagueView }
/** Who has finished a level and how: `v` launches, `t` seconds. */
export interface PassRow extends BoardRow { t: number }
export interface PassView { top: PassRow[]; me: PassRow | null; total: number }

/** A player's page, open to everyone who meets the name in the game. */
export interface Profile {
  k: string; name: string; look: Look; me: boolean; fr: boolean;
  /** Shown to friends only: in the game right now, own wins and losses against this friend, the id to challenge. */
  on?: boolean; vs?: [number, number]; id?: string;
  /** The viewer has already offered friendship. */
  sent?: boolean;
  cups: number; peak: number; /** Place among all ranked players, 0 without cups. */ place: number;
  climb: number; lv: number; stars: number; wins: number; /** The best climb can be watched. */ tp?: boolean;
}

/** A challenge: somebody's checked climb, to be watched and beaten in the same tower. Its link carries `c_<code>`. */
export interface DareView { /** The tape. */ t: string; m: number; name: string; look: Look; /** The viewer's own one. */ me: boolean }

export const COUNTDOWN = 3400;
/** The first round against a stranger starts with an introduction. */
export const MEETING = 5800;
/** Rounds needed to win a match. */
export const WINS = 2;
/** World units in a metre. */
export const METRE = 30;
/** Goo level by round time in seconds: identical on both phones without any traffic. */
export function duelGoo(t: number) {
  const s = Math.max(0, t), k = Math.min(s, 80);
  return 620 - (75 * k + 1.7 * k * k + (s - k) * 347);
}
/** Whether goo has covered everything a blob ever reached: such a blob is dead, even if its phone is silent. */
export const drowned = (metres: number, t: number) => duelGoo(t) < -20 - (metres + 1) * METRE;
