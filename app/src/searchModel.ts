/** What the Largest files screen looks for: pure helpers without UI or IPC. */

/**
 * The options worth showing for how much there is of each: `sizes` is null while that is not
 * known yet and has no entry for what could not be found out.
 */
export function shownOptions<T extends string>(
  all: readonly T[],
  chosen: T | '',
  sizes: Partial<Record<T, number>> | null,
): T[] {
  return all.filter((id) => id === chosen || (sizes !== null && sizes[id] !== 0));
}
