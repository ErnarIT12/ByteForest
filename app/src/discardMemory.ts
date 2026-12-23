/**
 * What was queued at every location, so that a new scan of it can bring the queue back. Held
 * by path, because node ids only mean something within one scan, and only while the app runs.
 */
import { findNodes, type DiscardSummary, type KnownEntry } from './api';

/** What did not come back with a queue. */
export interface QueueLoss {
  /** Items the new scan does not have. */
  missing: number;
  /** Duplicates: their comparison only holds for the scan it was made in. */
  copies: number;
}

const queues = new Map<string, { entries: KnownEntry[]; loss: QueueLoss }>();

/**
 * Remembers the queued `ids` for `location` in place of what was queued there before.
 * `summary` describes them; one it does not list yet cannot be found again.
 */
export function rememberQueue(
  location: string,
  ids: ReadonlySet<number>,
  summary: DiscardSummary | null,
): void {
  if (ids.size === 0) {
    queues.delete(location);
    return;
  }
  const items = summary?.items.filter((item) => ids.has(item.id)) ?? [];
  const entries = items
    .filter((item) => !item.verified_copy)
    .map(({ path, is_dir }) => ({ path, is_dir }));
  const loss = { missing: ids.size - items.length, copies: items.length - entries.length };
  queues.set(location, { entries, loss });
}

/** The queue of `location` as nodes of the scan `scanId`, or null when nothing was queued. */
export async function recallQueue(
  location: string,
  scanId: number,
): Promise<{ ids: number[]; loss: QueueLoss } | null> {
  const known = queues.get(location);
  if (!known) return null;
  const { entries, loss } = known;
  // Without an answer none of them is known to be there.
  const nodes = entries.length > 0 ? await findNodes(scanId, entries).catch(() => []) : [];
  const ids = nodes.filter((node) => node !== null);
  return { ids, loss: { ...loss, missing: loss.missing + entries.length - ids.length } };
}

/** Forgets every queue (tests). */
export function forgetQueues(): void {
  queues.clear();
}
