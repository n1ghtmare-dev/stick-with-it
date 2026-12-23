/** What the server sends to the owner's dashboard. */
export interface AdminUser {
  id: string; name: string; un: string; lang: 'ru' | 'en'; src: string; plat: string;
  /** First and last visit, ms. */
  at: number; seen: number; on: boolean;
  /** Moscow day numbers with a visit. */
  days: number[]; opens: number;
  /** Seconds in the game. */
  time: number;
  /** One bit per finished level. */
  lv: number; stars: number; drops: number; jumps: number; pops: number; best: number; wins: number; losses: number; /** Rank with its cups; invited friends who play. */ rank: string; cups: number; refs: number; friends: string[];
}
export interface AdminData {
  now: number; today: number; duels: number;
  /** [day, duels, seconds played by everyone]. */
  log: [day: number, duels: number, seconds: number][];
  users: AdminUser[];
}
