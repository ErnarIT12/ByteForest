/** Where the arrow keys and their kin lead in the folder tree. */
import type { Row } from './treeModel';

/** Rows that Page Up and Page Down pass, as in every list of the app. */
const PAGE = 10;

/**
 * Whether the line in `row` that loads more entries waits for a click instead of loading them as
 * soon as it is on screen: above the view, or above a `selected` item in it, the new entries
 * would push away what is being looked at.
 */
export function waitsForClick(row: number, selected: number, view: { startIndex: number; endIndex: number }): boolean {
  return row < view.startIndex || (row < selected && selected <= view.endIndex);
}

/** The nearest row of an item from `row` on in the direction `step`, or -1. Lines that load more are none. */
export function itemRow(rows: readonly Row[], row: number, step: 1 | -1): number {
  let at = row;
  while (at >= 0 && at < rows.length && rows[at].kind !== 'node') at += step;
  return at < rows.length ? at : -1;
}

/** The row that `key` leads to from `cursor`, or null when it is not for moving up or down. */
export function rowAfter(rows: readonly Row[], cursor: number, key: string): number | null {
  const steps = { ArrowUp: -1, ArrowDown: 1, PageUp: -PAGE, PageDown: PAGE, Home: -rows.length }[key];
  if (steps === undefined) return null;
  if (cursor < 0) return 0;
  const wanted = Math.max(0, Math.min(rows.length - 1, cursor + steps));
  const forward = steps > 0 ? 1 : -1;
  const row = itemRow(rows, wanted, forward);
  // Behind the last item there may be only a line that loads more.
  return row >= 0 ? row : Math.max(cursor, itemRow(rows, wanted, -1));
}
