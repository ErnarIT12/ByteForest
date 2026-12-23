/** Pure selection and pagination helpers for the Duplicate Finder view. */
import type { DuplicateCopy, DuplicateGroup, HashProgress } from './api';
import { formatBytes, formatInt } from './format';
import { strings } from './strings';

export type KeepRule = 'oldest' | 'newest' | 'shortestPath';

/** Number of duplicate groups rendered per batch before clicking "Show more". */
export const DUPES_PAGE_SIZE = 50;

export const DEFAULT_MIN_SIZE = 1024 * 1024;

export const MIN_SIZES = [
  { label: '100 KB+', value: 100 * 1024 },
  { label: '1 MB+', value: DEFAULT_MIN_SIZE },
  { label: '10 MB+', value: 10 * 1024 * 1024 },
  { label: '100 MB+', value: 100 * 1024 * 1024 },
  { label: '1 GB+', value: 1024 * 1024 * 1024 },
  { label: 'Any (> 0 B)', value: 1 },
] as const;

/** What a finished search found, in a sentence. */
export function foundText({ groups, bytes }: { groups: number; bytes: number }): string {
  if (groups === 0) return strings.dupesFinishedNone;
  return strings.dupesFinished(formatInt(groups), groups === 1, formatBytes(bytes));
}

/** Completion percentage (0..100) for a hashing progress snapshot. */
export function progressPercent(progress: HashProgress | null): number {
  if (!progress) return 0;
  if (progress.bytes_total > 0) {
    return Math.min(100, Math.round((progress.bytes_done * 100) / progress.bytes_total));
  }
  if (progress.files_total > 0) {
    return Math.min(100, Math.round((progress.files_done * 100) / progress.files_total));
  }
  return 0;
}

function hasKnownMtime(copy: DuplicateCopy): boolean {
  return Number.isFinite(copy.mtime) && copy.mtime > 0;
}

/** Deterministic tie-breaker: shorter path, then lexicographical path, then smallest id. */
function compareTieBreak(a: DuplicateCopy, b: DuplicateCopy): number {
  if (a.path.length !== b.path.length) return a.path.length - b.path.length;
  if (a.path !== b.path) return a.path < b.path ? -1 : 1;
  return a.id - b.id;
}

function compareByRule(a: DuplicateCopy, b: DuplicateCopy, rule: KeepRule): number {
  if (rule === 'shortestPath') {
    return compareTieBreak(a, b);
  }
  const aKnown = hasKnownMtime(a);
  const bKnown = hasKnownMtime(b);
  if (aKnown !== bKnown) return aKnown ? -1 : 1;
  if (aKnown && bKnown && a.mtime !== b.mtime) {
    return rule === 'oldest' ? a.mtime - b.mtime : b.mtime - a.mtime;
  }
  return compareTieBreak(a, b);
}

/**
 * Picks the single copy to keep according to `rule`, or `null` when `copies` is empty.
 *
 * - `oldest`: smallest positive `mtime` (unknown `mtime <= 0` sorts last).
 * - `newest`: largest positive `mtime` (unknown `mtime <= 0` sorts last).
 * - `shortestPath`: shortest `path.length`.
 *
 * Ties always break by shorter path, then lexicographical path, then smallest `id`.
 */
export function pickCopyToKeep(
  copies: readonly DuplicateCopy[],
  rule: KeepRule,
): DuplicateCopy | null {
  if (copies.length === 0) return null;
  let best = copies[0];
  for (let i = 1; i < copies.length; i += 1) {
    const candidate = copies[i];
    if (compareByRule(candidate, best, rule) < 0) {
      best = candidate;
    }
  }
  return best;
}

/**
 * Computes which copy ids to keep and which extra copies to queue for cleanup across `groups`.
 * Every group with at least two copies keeps one copy and queues the rest; never queues all
 * copies of any group.
 */
export function planAutoSelect(
  groups: readonly DuplicateGroup[],
  rule: KeepRule,
): { keepIds: number[]; queueIds: number[] } {
  const keepIds: number[] = [];
  const queueIds: number[] = [];
  for (const group of groups) {
    if (group.copies.length < 2) continue;
    const keep = pickCopyToKeep(group.copies, rule);
    if (!keep) continue;
    keepIds.push(keep.id);
    for (const copy of group.copies) {
      if (copy.id !== keep.id) {
        queueIds.push(copy.id);
      }
    }
  }
  return { keepIds, queueIds };
}
