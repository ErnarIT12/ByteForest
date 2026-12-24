import { describe, expect, it } from 'vitest';
import type { PastScan } from './api';
import { nearestPoint, sizeAxis, trendOf } from './trendModel';

const KB = 1024;
const GB = 1024 ** 3;
const HOUR = 3_600_000;

const scan = (hour: number, gigabytes: number | null, method: PastScan['method'] = 'Walk'): PastScan => ({
  target: 'C:',
  finished_unix_ms: hour * HOUR,
  bytes: gigabytes === null ? null : gigabytes * GB,
  method,
  snapshot: null,
});

describe('sizeAxis', () => {
  const labels = (low: number, high: number) => sizeAxis(low, high).ticks.map(({ label }) => label);

  it('has a few round sizes that enclose what is shown', () => {
    expect(labels(606.1 * GB, 641.9 * GB)).toEqual(['600 GB', '620 GB', '640 GB', '660 GB']);
    expect(labels(71.31 * GB, 84.02 * GB)).toEqual(['70 GB', '75 GB', '80 GB', '85 GB']);
    expect(labels(0, 3 * KB)).toEqual(['0 KB', '1 KB', '2 KB', '3 KB']);
    expect(labels(1000 * GB, 1100 * GB)).toEqual(['0.95 TB', '1.00 TB', '1.05 TB', '1.10 TB']);
  });

  it('does not blow up a small change', () => {
    // Two percent of the size at least, so 100 MB more on a full drive stay a small step.
    const { from, to } = sizeAxis(500 * GB, 500.1 * GB);
    expect(to - from).toBeGreaterThanOrEqual(10 * GB);
    expect(from).toBeLessThan(500 * GB);
    expect(to).toBeGreaterThan(500.1 * GB);
  });

  it('never goes below nothing', () => {
    expect(labels(0, 0)).toEqual(['0 B', '1 B']);
    expect(sizeAxis(1, 40 * GB).from).toBe(0);
  });

  it('puts every tick where it belongs', () => {
    const { ticks } = sizeAxis(606.1 * GB, 641.9 * GB);
    expect(ticks.map(({ y }) => Math.round(y))).toEqual([100, 67, 33, 0]);
  });
});

describe('trendOf', () => {
  it('places the scans in time, the oldest first', () => {
    const trend = trendOf([scan(100, 660), scan(25, 630), scan(0, 600)]);
    expect(trend?.points.map(({ x }) => x)).toEqual([0, 25, 100]);
    expect(trend?.points.map(({ y }) => Math.round(y))).toEqual([100, 50, 0]);
    expect(trend?.points.map(({ change }) => change && change.bytes / GB)).toEqual([null, 30, 30]);
  });

  it('needs three scans to show a course', () => {
    expect(trendOf([scan(9, 2), scan(1, 1)])).toBeNull();
    expect(trendOf([scan(9, 2), scan(5, null), scan(1, 1)])).toBeNull();
    expect(trendOf([])).toBeNull();
    expect(trendOf([scan(9, null)])).toBeNull();
  });

  it('has nothing to show while the size stays the same', () => {
    expect(trendOf([scan(9, 2), scan(5, 2), scan(1, 2)])).toBeNull();
  });

  it('shows scans made like the newest one', () => {
    const mixed = [scan(9, 5), scan(8, 90, 'Mft'), scan(7, 4), scan(6, 3, null), scan(5, 80, 'Mft')];
    const sizes = (scans: PastScan[]) => trendOf(scans)?.points.map(({ scan: { bytes } }) => bytes / GB);
    expect(sizes(mixed)).toEqual([3, 4, 5]);
    expect(sizes(mixed.slice(1))).toEqual([80, 3, 90]);
  });

  it('survives dates that make no sense', () => {
    const same = trendOf([scan(9, 3), scan(9, 2), scan(9, 1)]);
    for (const { x, y } of same?.points ?? []) expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
    expect(same?.points).toHaveLength(3);
  });
});

describe('nearestPoint', () => {
  const points = trendOf([scan(100, 3), scan(40, 2), scan(0, 1)])?.points ?? [];

  it('is the one closest in time, also beyond the ends', () => {
    expect([-10, 5, 19, 21, 69, 71, 300].map((x) => nearestPoint(points, x))).toEqual([0, 0, 0, 1, 1, 2, 2]);
  });
});
