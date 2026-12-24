/** Rows that Page Up and Page Down pass. */
const PAGE = 10;

/** The row that `key` leads to from the row `at` of `count`, or null when it leads nowhere. */
export function rowForKey(key: string, at: number, count: number): number | null {
  if (count === 0) return null;
  const last = count - 1;
  switch (key) {
    case 'ArrowDown': return Math.min(at + 1, last);
    case 'ArrowUp': return Math.max(at - 1, 0);
    case 'PageDown': return Math.min(at + PAGE, last);
    case 'PageUp': return Math.max(at - PAGE, 0);
    case 'Home': return 0;
    case 'End': return last;
    default: return null;
  }
}
