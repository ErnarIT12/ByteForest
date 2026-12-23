/** What the chart of one location is made of: how large it was from scan to scan. */
import type { PastScan } from './api';
import { comparable, isSized, lastChange, type Growth, type SizedScan } from './historyModel';

/** Two scans show no course; the change beside the location says it all. */
const MIN_POINTS = 3;
/** The axis covers at least this share of the size, so that a little does not look like a lot. */
const MIN_SPAN = 0.02;
const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

/** Positions are percent of the plot: `x` from its left, `y` from its top. */
export interface SizeAxis {
  from: number;
  to: number;
  ticks: { label: string; y: number }[];
}

/** An axis with a few round sizes around `low` to `high`. */
export function sizeAxis(low: number, high: number): SizeAxis {
  const power = Math.min(Math.floor(Math.log2(Math.max(high, 1)) / 10), UNITS.length - 1);
  const unit = 1024 ** power;
  const span = Math.max(high - low, high * MIN_SPAN) / unit;
  const start = Math.max(0, (low + high) / 2 / unit - span / 2);

  // The smallest of 1, 2, 5, 10, 20, … that makes do with three steps, or four when they do not fall in line.
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(span / 3, Number.MIN_VALUE)));
  const wanted = [1, 2, 5, 10].map((n) => n * magnitude).find((n) => n >= span / 3) ?? magnitude;
  // There is nothing between one byte and the next.
  const step = power === 0 ? Math.max(1, wanted) : wanted;
  const decimals = Math.max(0, -Math.floor(Math.log10(step)));

  const first = Math.floor(start / step);
  const last = Math.max(first + 1, Math.ceil((start + span) / step));
  return {
    from: first * step * unit,
    to: last * step * unit,
    ticks: Array.from({ length: last - first + 1 }, (_, i) => ({
      label: `${((first + i) * step).toFixed(decimals)} ${UNITS[power]}`,
      y: 100 * (1 - i / (last - first)),
    })),
  };
}

export interface TrendPoint {
  scan: SizedScan;
  /** Since the scan before. */
  change: Growth | null;
  x: number;
  y: number;
}

export interface Trend {
  /** Oldest first. */
  points: TrendPoint[];
  ticks: SizeAxis['ticks'];
}

/** The course of `scans`, which are newest first, as far as they compare with the newest one. */
export function trendOf(scans: readonly PastScan[]): Trend | null {
  const newest = scans.find(isSized);
  if (!newest) return null;
  const shown = scans
    .flatMap((scan, i) => (isSized(scan) && comparable(scan, newest) ? [{ scan, change: lastChange(scans, i) }] : []))
    .reverse();
  const sizes = shown.map(({ scan }) => scan.bytes);
  const [low, high] = [Math.min(...sizes), Math.max(...sizes)];
  // A straight line would only repeat that nothing changed.
  if (shown.length < MIN_POINTS || low === high) return null;
  const { from, to, ticks } = sizeAxis(low, high);
  const start = shown[0].scan.finished_unix_ms;
  const time = newest.finished_unix_ms - start || 1;
  return {
    points: shown.map(({ scan, change }) => ({
      scan,
      change,
      x: (100 * (scan.finished_unix_ms - start)) / time,
      y: (100 * (to - scan.bytes)) / (to - from),
    })),
    ticks,
  };
}

/** The number of the point that is closest to `x`. */
export function nearestPoint(points: readonly TrendPoint[], x: number): number {
  let nearest = 0;
  points.forEach((point, i) => {
    if (Math.abs(point.x - x) < Math.abs(points[nearest].x - x)) nearest = i;
  });
  return nearest;
}
