/** Pure rules behind the saved scans: how their dates are said and what can be done with them. */
import type { PastScan, ResultSource } from './api';
import { formatUnixMs } from './format';
import { strings } from './strings';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "just now", "5 min ago", "2 h ago", "3 d ago"; older than 30 days a plain date. */
export function formatRelativeTime(ms: number, now: number): string {
  if (!Number.isFinite(ms) || !Number.isFinite(now)) return '';
  const age = now - ms;
  if (age < MINUTE) return strings.justNow;
  if (age < HOUR) return strings.minutesAgo(Math.floor(age / MINUTE));
  if (age < DAY) return strings.hoursAgo(Math.floor(age / HOUR));
  if (age < 30 * DAY) return strings.daysAgo(Math.floor(age / DAY));
  return formatUnixMs(ms);
}

const fullFormat = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** Absolute date and time of a unix time in ms ("Nov 15, 2026, 02:30 PM"), "" when unusable. */
export function formatUnixMsFull(ms: number): string {
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? '' : fullFormat.format(d);
}

const timeFormat = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit' });

/** Unix milliseconds → "02:05 PM". */
export const formatTime = (ms: number): string => timeFormat.format(new Date(ms));

/** When something was, in few words: the time if it was on the day of `now`, else the date. */
export function formatSince(ms: number, now: number): string {
  const date = new Date(ms);
  return date.toDateString() === new Date(now).toDateString() ? formatTime(ms) : formatUnixMs(ms);
}

/** Targets are drive roots and paths; they compare without regard to case. */
export const sameScanTarget = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** The pieces of app state the rules below depend on. */
export interface ResultContext {
  scanning: boolean;
  resultScanId: number | null;
  resultTarget: string | null;
  resultSource: ResultSource;
}

/** A snapshot can be opened while no scan is running. */
export const canOpenSnapshot = (ctx: Pick<ResultContext, 'scanning'>): boolean => !ctx.scanning;

type SavedScan = Pick<PastScan, 'target' | 'finished_unix_ms'>;

/** Whether `scan` is the one of `target` that finished at `time`. */
export const isScan = (scan: SavedScan, target: string, time: number | undefined): boolean =>
  time === scan.finished_unix_ms && sameScanTarget(target, scan.target);

/** Whether the result on the screen is this very scan, live or from its snapshot. */
export function isOnScreen(
  { resultSource: source, resultTarget }: Pick<ResultContext, 'resultSource' | 'resultTarget'>,
  scan: SavedScan,
): boolean {
  const time = source.kind === 'live' ? source.finished_unix_ms : source.created_unix_ms;
  return resultTarget !== null && isScan(scan, resultTarget, time);
}

/** Why the result on the screen cannot be compared with `scan`, or null when it can. */
export function compareDisabledReason(ctx: ResultContext, scan: SavedScan): string | null {
  if (ctx.scanning) return strings.scanRunning;
  if (ctx.resultScanId === null || ctx.resultTarget === null) return strings.compareNeedsScan;
  if (ctx.resultSource.kind !== 'live') return strings.compareNeedsLive;
  if (!sameScanTarget(ctx.resultTarget, scan.target)) return strings.compareOtherPlace;
  return isOnScreen(ctx, scan) ? strings.snapshotIsOnScreen : null;
}

/** Whether items of the shown result may be queued for the trash, and moved while no scan runs. */
export const canChangeDisk = (source: ResultSource): boolean => source.kind === 'live';

/** Why nothing of the shown result can be moved to the trash right now, or null when it can. */
export function moveBlockedReason(
  ctx: Pick<ResultContext, 'scanning' | 'resultSource'>,
): string | null {
  if (!canChangeDisk(ctx.resultSource)) return strings.snapshotReadOnly;
  return ctx.scanning ? strings.scanRunning : null;
}
