/** Pure helpers for the grouped "Top apps" list on Overview. */
import type { ProcessGroup, ProcessInfo, ProcessSort } from './api';

/** Most member processes shown under one expanded group. */
export const GROUP_CHILD_LIMIT = 10;

export const DEFAULT_PROCESS_SORT: ProcessSort = 'memory';

export function parseProcessSort(value: unknown): ProcessSort {
  return value === 'cpu' || value === 'memory' ? value : DEFAULT_PROCESS_SORT;
}

type Metrics = Pick<ProcessInfo, 'memory_bytes' | 'cpu_pct'>;

/** Value of the active metric (non-finite readings count as zero). */
export function metricValue(item: Metrics, sort: ProcessSort): number {
  const value = sort === 'cpu' ? item.cpu_pct : item.memory_bytes;
  return Number.isFinite(value) ? value : 0;
}

function compareMetrics(a: Metrics, b: Metrics, sort: ProcessSort): number {
  const other: ProcessSort = sort === 'cpu' ? 'memory' : 'cpu';
  return metricValue(b, sort) - metricValue(a, sort) || metricValue(b, other) - metricValue(a, other);
}

/** Groups ordered by the active metric (ties: other metric, name, key). Never mutates the input. */
export function orderGroups(groups: readonly ProcessGroup[], sort: ProcessSort): ProcessGroup[] {
  return [...groups].sort(
    (a, b) => compareMetrics(a, b, sort) || a.name.localeCompare(b.name) || a.key.localeCompare(b.key),
  );
}

/** Largest active-metric value among `items`; bars are relative to this. */
export function maxMetric(items: readonly Metrics[], sort: ProcessSort): number {
  return items.reduce((max, item) => Math.max(max, metricValue(item, sort)), 0);
}

/** Bar width in percent: 0 for no value, otherwise at least 2 so a sliver stays visible. */
export function barWidthPct(value: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || value <= 0 || max <= 0) return 0;
  return Math.min(100, Math.max(2, (value * 100) / max));
}

export function isExpandable(group: Pick<ProcessGroup, 'member_count'>): boolean {
  return group.member_count > 1;
}

export interface VisibleMembers {
  shown: ProcessInfo[];
  /** Processes in the group that are not listed (cap or backend limit). */
  more: number;
}

/** Members sorted by the active metric, capped at `limit`, with the hidden remainder. */
export function visibleMembers(
  group: Pick<ProcessGroup, 'members' | 'member_count'>,
  sort: ProcessSort,
  limit = GROUP_CHILD_LIMIT,
): VisibleMembers {
  const sorted = [...group.members].sort((a, b) => compareMetrics(a, b, sort) || a.pid - b.pid);
  const shown = sorted.slice(0, limit);
  return { shown, more: Math.max(0, Math.max(group.member_count, sorted.length) - shown.length) };
}

/** One-decimal CPU readout (`3.5%`); non-finite values read as `0.0%`. */
export function formatCpuPct(value: number): string {
  return `${(Number.isFinite(value) ? value : 0).toFixed(1)}%`;
}

/** Returns a new set with `key` added or removed. */
export function toggleKey(set: ReadonlySet<string>, key: string): Set<string> {
  const next = new Set(set);
  if (!next.delete(key)) next.add(key);
  return next;
}

/** Drops keys that are no longer present; returns the same set when nothing changed. */
export function pruneKeys(set: ReadonlySet<string>, present: readonly string[]): ReadonlySet<string> {
  const live = new Set(present);
  let changed = false;
  const next = new Set<string>();
  for (const key of set) {
    if (live.has(key)) next.add(key);
    else changed = true;
  }
  return changed ? next : set;
}
