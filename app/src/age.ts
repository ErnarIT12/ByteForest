/** How long files have not changed, as the colors of the map tell it. */
import type { ResultSource } from './api';
import { filetimeToDate } from './format';

/**
 * Days without a change that part one age from the next. The filter of Largest files offers the
 * same, so that what the map shows can be listed there.
 */
export const AGE_LIMITS: readonly number[] = [182, 365, 730, 1826];

const DAY_MS = 86_400_000;

/**
 * How many of the limits a file had outlasted when the scan was taken (ms since 1970). Null
 * when its last change (a FILETIME, 0 when not known) or the time of the scan is not known.
 */
export function ageStep(modified: number, taken: number | null): number | null {
  const changed = filetimeToDate(modified);
  if (changed === null || taken === null) return null;
  const days = (taken - changed.getTime()) / DAY_MS;
  const within = AGE_LIMITS.findIndex((limit) => days <= limit);
  return within < 0 ? AGE_LIMITS.length : within;
}

/** When a result was taken, in ms since 1970: its files are as old as they were then. */
export const takenAt = (source: ResultSource): number | null =>
  (source.kind === 'snapshot' ? source.created_unix_ms : source.finished_unix_ms ?? null);
