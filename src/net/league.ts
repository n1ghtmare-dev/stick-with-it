/** Calendar of the weekly league. Shared by the game and the server, so both always mean the same week. */
const DAY = 86400_000;

/** Weeks run from Monday to Sunday; `day` is the number of the daily route. */
export const weekOf = (day: number) => Math.floor((day + 3) / 7);
const mondayOf = (week: number) => week * 7 - 3;
/** The week closes on Monday at noon in Moscow: by then Sunday is over for players in America too. */
export const closeOf = (week: number) => (mondayOf(week) + 7) * DAY + 9 * 3600_000;
/** Places with a prize. */
export const PODIUM = 3;
