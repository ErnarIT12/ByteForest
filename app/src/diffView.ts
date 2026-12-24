/** Presentation of a node's snapshot comparison result. */
import type { BaselineInfo, ChangeEntry, ChangeList, GoneInfo } from './api';
import { formatBytes, formatDelta } from './format';
import { formatUnixMsFull, sameScanTarget } from './snapshotsModel';
import { strings } from './strings';

export type DeltaTone = 'added' | 'grown' | 'shrunk' | 'removed';

export interface DeltaCell {
  /** Text shown in the cell; the sign or the word of the badge carries the meaning, not colour. */
  text: string;
  tone: DeltaTone;
}

/** What the delta column shows for a node; null (nothing) when it did not change. */
export function deltaCell(diff: Pick<ChangeEntry, 'status' | 'delta'> | null | undefined): DeltaCell | null {
  if (!diff) return null;
  switch (diff.status) {
    case 'added':
      return { text: strings.diffNew, tone: 'added' };
    case 'grown':
      return { text: formatDelta(diff.delta), tone: 'grown' };
    case 'shrunk':
      return { text: formatDelta(diff.delta), tone: 'shrunk' };
    case 'removed':
      return { text: strings.diffGone, tone: 'removed' };
    default:
      return null;
  }
}

/** What a comparison comes to, with the result of `target` on the screen; `date` words its start. */
export function comparisonText(
  baseline: BaselineInfo,
  target: string | null,
  date: (ms: number) => string = formatUnixMsFull,
): string {
  const when = date(baseline.created_unix_ms);
  const text = baseline.total_delta === 0
    ? strings.sameSizeSince(when)
    : strings.changedSince(formatDelta(baseline.total_delta), when);
  const sameLocation = target !== null && sameScanTarget(baseline.label, target);
  return sameLocation ? text : `${text} · ${baseline.label}`;
}

/** One line above the list of changes: what is new and what is gone altogether. */
export function changesSummary({ added, removed, changes }: ChangeList): string {
  if (changes.length === 0) return strings.changesNone;
  const part = (what: GoneInfo, text: typeof strings.changesNew) =>
    what.count > 0 ? [text(formatBytes(what.bytes), what.count)] : [];
  const line = [
    ...part(added, strings.changesNew),
    ...part(removed, strings.changesGone),
    strings.changesOrder,
  ].join(' · ');
  return line[0].toUpperCase() + line.slice(1);
}
