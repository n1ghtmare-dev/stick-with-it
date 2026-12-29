import type { BoardView } from '../net/protocol.ts';

/** Equal heights keep their original order. Outside the visible rows we only
 * know the player's own score, so aim for a personal best instead. */
export function nextTarget(board: BoardView | null, best: number) {
  const me = board?.me;
  const rows = board?.top ?? [];
  const above = me && rows.find(r => r.n === me.n - 1);
  const base = Math.max(best, me?.v ?? 0);
  return above && above.v >= base
    ? { metres: above.v + 1, place: rows.find(r => r.v === above.v)!.n }
    : { metres: base + 1, place: 0 };
}
