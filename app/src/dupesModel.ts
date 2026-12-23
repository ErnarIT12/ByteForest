/** Pure selection and pagination helpers for the Duplicate Finder view. */
import type { DuplicateCopy, DuplicateGroup, HashProgress } from './api';
import { formatBytes } from './format';
import { strings } from './strings';

/** Which copy of a group stays, in the order they are offered. */
export const KEEP_RULES = ['oldest', 'newest', 'shortestPath'] as const;
export type KeepRule = (typeof KEEP_RULES)[number];
/** What can be asked to stay of a group: the copy that a rule picks, or all of them. */
export type Keep = KeepRule | 'all';

/** Number of duplicate groups rendered per batch before clicking "Show more". */
export const DUPES_PAGE_SIZE = 50;

/** Copies of a group that are listed at first, and how many come with every "Show more". */
const COPIES_SHOWN = 10;
export const COPIES_STEP = 100;

export const DEFAULT_MIN_SIZE = 1024 * 1024;

export const MIN_SIZES = [
  { label: '100 KB+', value: 100 * 1024 },
  { label: '1 MB+', value: DEFAULT_MIN_SIZE },
  { label: '10 MB+', value: 10 * 1024 * 1024 },
  { label: '100 MB+', value: 100 * 1024 * 1024 },
  { label: '1 GB+', value: 1024 * 1024 * 1024 },
  { label: strings.dupesAnySize, value: 1 },
] as const;

/** What a finished search found, in a sentence. */
export function foundText({ groups, bytes }: { groups: number; bytes: number }): string {
  if (groups === 0) return strings.dupesFinishedNone;
  return strings.dupesFinished(groups, formatBytes(bytes));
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

/** Tells whether a copy goes: with the selection or with a folder in it. */
export type Goes = (copy: DuplicateCopy) => boolean;

/** The copies of some groups, and which of them each rule keeps: one of every group. */
export interface KeepChoices {
  copies: readonly DuplicateCopy[];
  kept: Readonly<Record<KeepRule, readonly DuplicateCopy[]>>;
}

export function keepChoices(groups: readonly DuplicateGroup[]): KeepChoices {
  const kept = (rule: KeepRule) => groups.flatMap(({ copies }) => pickCopyToKeep(copies, rule) ?? []);
  return {
    copies: groups.flatMap(({ copies }) => copies),
    kept: { oldest: kept('oldest'), newest: kept('newest'), shortestPath: kept('shortestPath') },
  };
}

/**
 * The rule that keeps the very copies that stay, or null when none does. Where several of them
 * do, it is the one that was `chosen`.
 */
export function ruleInForce({ copies, kept }: KeepChoices, goes: Goes, chosen: KeepRule | null): KeepRule | null {
  const staying = copies.length - copies.filter(goes).length;
  const fits = (rule: KeepRule) => staying > 0 && kept[rule].length === staying && !kept[rule].some(goes);
  if (chosen && fits(chosen)) return chosen;
  return KEEP_RULES.find(fits) ?? null;
}

/** The only one of `copies` that stays, or null when that is none or several. */
export function onlyCopyLeft(copies: readonly DuplicateCopy[], goes: Goes): number | null {
  let left: number | null = null;
  for (const copy of copies) {
    if (goes(copy)) continue;
    if (left !== null) return null;
    left = copy.id;
  }
  return left;
}

/** What stays of the copies, in words. */
export function keepText(choices: KeepChoices, goes: Goes, chosen: KeepRule | null): string {
  const rule = ruleInForce(choices, goes, chosen);
  if (rule) return strings.dupesKeep[rule];
  const all = choices.copies.length;
  const staying = all - choices.copies.filter(goes).length;
  if (staying === all) return strings.dupesKeep.all;
  return staying === 0 ? strings.dupesKeep.none : strings.dupesKeepSome(staying, all);
}

/** The first `count` copies. The one that stays is always among them, if need be as the last. */
export function shownCopies(copies: readonly DuplicateCopy[], count: number, kept: number | null): DuplicateCopy[] {
  const shown = copies.slice(0, count);
  const hidden = kept === null ? undefined : copies.slice(count).find(({ id }) => id === kept);
  return hidden ? [...shown.slice(0, -1), hidden] : shown;
}

/** `groups` with the oldest copy of each first and those without a date last. */
export const oldestFirst = (groups: readonly DuplicateGroup[]): DuplicateGroup[] =>
  groups.map((group) => ({ ...group, copies: [...group.copies].sort((a, b) => compareByRule(a, b, 'oldest')) }));

/** A group with its place in the list. */
export interface ListedGroup {
  key: string;
  group: DuplicateGroup;
  /** How many of its copies have a row. */
  shown: number;
  /** The number of its first row, the header. */
  start: number;
  /** How many rows it takes: the header, the copies and the way to more of them. */
  rows: number;
}

/** `groups` in rows that are numbered through. `more` tells how often one was asked for more copies. */
export function listGroups(
  groups: readonly DuplicateGroup[],
  more: Readonly<Record<string, number>>,
): { listed: ListedGroup[]; rows: number } {
  let start = 0;
  const listed = groups.map((group) => {
    const key = `${group.size}:${group.hash}`;
    const count = group.copies.length;
    const limit = COPIES_SHOWN + (more[key] ?? 0) * COPIES_STEP;
    // The row that offers a single copy would take the room of that copy.
    const shown = count <= limit + 1 ? count : limit;
    const one = { key, group, shown, start, rows: 1 + shown + (count > shown ? 1 : 0) };
    start += one.rows;
    return one;
  });
  return { listed, rows: start };
}
