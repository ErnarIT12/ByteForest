/** Pure helpers behind the Discard Pile: the queue of node ids and what a batch did with it. */
import { MAX_DISCARD_IDS, type FailedItem, type Unseen } from './api';
import type { QueueLoss } from './discardMemory';
import { formatBytes, formatInt } from './format';
import { strings } from './strings';

/** How the last batch move ended. */
export interface DiscardOutcome {
  moved: number;
  bytes: number;
  failed: readonly FailedItem[];
  /** The batch ended early; items that had no turn are still queued. */
  stopped: boolean;
  /** Set when the whole batch could not run. */
  error: string | null;
}

/** What a batch did, in a few sentences. */
export function outcomeText({ moved, bytes, failed, stopped, error }: DiscardOutcome, isMac: boolean): string {
  if (error !== null) return strings.discardBatchFailed(error);
  const parts = [
    stopped && strings.discardStopped,
    moved > 0
      ? strings.discardMoved(formatInt(moved), formatBytes(bytes), moved === 1, strings.trashBinName(isMac))
      : strings.discardNothingMoved,
    failed.length > 0 && strings.discardNotMoved(formatInt(failed.length)),
    stopped && strings.discardRestQueued,
  ];
  return parts.filter(Boolean).join(' ');
}

/** What a new scan cost the queue, in a sentence or two. */
export function lossText({ missing, copies }: QueueLoss): string {
  const parts = [
    missing > 0 && strings.discardMissing(formatInt(missing), missing === 1),
    copies > 0 && strings.discardCopiesLeft(formatInt(copies), copies === 1),
  ];
  return parts.filter(Boolean).join(' ');
}

/** Whether moving `item` affects more than the scan shows of it. */
export const affectsMore = (item: Unseen): boolean => item.incomplete || item.in_cloud;

/** The `count` largest of `items`, the largest first. */
export function largest<T extends { size: number }>(items: readonly T[], count: number): T[] {
  return [...items].sort((a, b) => b.size - a.size).slice(0, count);
}

/**
 * `ids` plus the new `add` ids, without duplicates and without `rootId` (the scanned root
 * cannot be queued). Returns `ids` itself when nothing was added. Capped at `limit` entries.
 */
export function addIds(
  ids: readonly number[],
  add: readonly number[],
  rootId: number | null,
  limit = MAX_DISCARD_IDS,
): readonly number[] {
  const seen = new Set(ids);
  const next = [...ids];
  for (const id of add) {
    if (id === rootId || seen.has(id) || next.length >= limit) continue;
    seen.add(id);
    next.push(id);
  }
  return next.length === ids.length ? ids : next;
}

/** How many of the `wanted` ids found no room in `next`, which `addIds` made out of them. */
export function leftOut(
  next: readonly number[],
  wanted: readonly number[],
  rootId: number | null,
): number {
  const queued = new Set(next);
  return new Set(wanted.filter((id) => id !== rootId && !queued.has(id))).size;
}

/** `ids` without `gone`; returns `ids` itself when none of them is queued. */
export function removeIds(ids: readonly number[], gone: ReadonlySet<number>): readonly number[] {
  return ids.some((id) => gone.has(id)) ? ids.filter((id) => !gone.has(id)) : ids;
}

/**
 * Keeps the queued ids the backend still lists (it drops removed, invalid and nested ones),
 * in queue order. Returns `ids` itself when nothing vanished.
 */
export function pruneIds(
  ids: readonly number[],
  summary: { items: readonly { id: number }[] },
): readonly number[] {
  const alive = new Set(summary.items.map((item) => item.id));
  return ids.every((id) => alive.has(id)) ? ids : ids.filter((id) => alive.has(id));
}
