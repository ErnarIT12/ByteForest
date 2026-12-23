/** The scans that are remembered, by location, and what changed from one to the next. */
import type { PastScan } from './api';
import type { RecentScan } from './recentScans';
import { formatDelta } from './format';
import { sameScanTarget } from './snapshotsModel';
import { strings } from './strings';

/** The scans of one location, newest first; there is at least one. */
export interface ScanGroup {
  target: string;
  scans: readonly PastScan[];
}

/** A scan whose size is known. */
export type SizedScan = PastScan & { bytes: number };

/** The clocks that two records of the same scan were read from may be this far apart. */
const SAME_SCAN_MS = 60_000;

/**
 * The scans by location: first the location `shown` on the screen, then the one scanned last.
 * `recent` fills in for scans that the back end does not know, because it is still saving
 * them or is not to keep any.
 */
export function groupScans(
  past: readonly PastScan[],
  recent: readonly RecentScan[],
  shown: string | null,
): ScanGroup[] {
  const groups = new Map<string, PastScan[]>();
  const add = (scan: PastScan) => {
    const place = scan.target.toLowerCase();
    const scans = groups.get(place);
    if (scans) scans.push(scan);
    else groups.set(place, [scan]);
  };
  past.forEach(add);
  for (const { target, finishedAt, bytes } of recent) {
    const scans = groups.get(target.toLowerCase()) ?? [];
    if (scans.some((scan) => Math.abs(scan.finished_unix_ms - finishedAt) < SAME_SCAN_MS)) continue;
    add({ target, finished_unix_ms: finishedAt, bytes, method: null, snapshot: null });
  }
  const isShown = ({ target }: ScanGroup) => Number(shown !== null && sameScanTarget(shown, target));
  return [...groups.values()]
    .map((scans) => scans.sort((a, b) => b.finished_unix_ms - a.finished_unix_ms))
    .map((scans) => ({ target: scans[0].target, scans }))
    .sort((a, b) => isShown(b) - isShown(a) || b.scans[0].finished_unix_ms - a.scans[0].finished_unix_ms);
}

export const isSized = (scan: PastScan): scan is SizedScan => scan.bytes !== null;

/**
 * Whether the sizes of two scans say how the location changed. A scan as administrator counts
 * in another way: it sees protected folders, and a file with several names only once.
 */
export const comparable = (a: PastScan, b: PastScan): boolean =>
  a.method === null || b.method === null || a.method === b.method;

/** Whether `scans` were made in both ways, which do not compare. */
export const areMixed = (scans: readonly PastScan[]): boolean =>
  scans.some(({ method }) => method === 'Mft') && scans.some(({ method }) => method === 'Walk');

/** What a location gained, or lost, since an earlier scan. */
export interface Growth {
  since: SizedScan;
  bytes: number;
}

export const changeText = (bytes: number): string => (bytes === 0 ? strings.changeNone : formatDelta(bytes));

/** What `scan` found more than the first of `earlier` that it can be compared with. */
function growthSince(scan: PastScan, earlier: readonly PastScan[]): Growth | null {
  if (!isSized(scan)) return null;
  const since = earlier.find((one): one is SizedScan => isSized(one) && comparable(one, scan));
  return since ? { since, bytes: scan.bytes - since.bytes } : null;
}

/** The change since the scan before the one at `index` of `scans`, which are newest first. */
export const lastChange = (scans: readonly PastScan[], index: number): Growth | null =>
  growthSince(scans[index], scans.slice(index + 1));

/** The change since the oldest scan that the newest one can be compared with. */
export const totalChange = (scans: readonly PastScan[]): Growth | null =>
  growthSince(scans[0], scans.slice(1).reverse());
