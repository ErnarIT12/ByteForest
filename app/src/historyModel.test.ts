import { describe, expect, it } from 'vitest';
import type { PastScan } from './api';
import { groupScans, lastChange, totalChange } from './historyModel';

const HOUR = 3_600_000;

/** A scan `at` so many hours. */
const scan = (target: string, at: number, more: Partial<PastScan> = {}): PastScan => ({
  target,
  finished_unix_ms: at * HOUR,
  bytes: at * 100,
  method: 'Walk',
  snapshot: `${at}.bfsnap`,
  ...more,
});
const recent = (target: string, at: number, bytes = 7) => ({ target, label: target, finishedAt: at * HOUR, bytes });

describe('groupScans', () => {
  it('puts the location scanned last first, and its newest scan', () => {
    const groups = groupScans([scan('C:', 5), scan('/data', 9), scan('c:', 7), scan('/data', 1)], [], null);
    expect(groups.map(({ target }) => target)).toEqual(['/data', 'c:']);
    expect(groups.map(({ scans }) => scans.map((s) => s.finished_unix_ms / HOUR))).toEqual([[9, 1], [7, 5]]);
  });

  it('starts with the location on the screen', () => {
    const past = [scan('C:', 5), scan('/data', 9), scan('D:', 7)];
    expect(groupScans(past, [], 'c:').map(({ target }) => target)).toEqual(['C:', '/data', 'D:']);
    expect(groupScans(past, [], 'E:').map(({ target }) => target)).toEqual(['/data', 'D:', 'C:']);
  });

  it('adds a recent scan that nobody else knows', () => {
    const [group, other] = groupScans([scan('C:', 5)], [recent('c:', 8), recent('/new', 2)], null);
    expect(group.scans.map((s) => [s.finished_unix_ms / HOUR, s.bytes, s.snapshot])).toEqual([
      [8, 7, null], [5, 500, '5.bfsnap'],
    ]);
    expect(other).toMatchObject({ target: '/new', scans: [{ bytes: 7, snapshot: null }] });
  });

  it('takes a recent scan for the saved one of the same moment', () => {
    const saved = scan('C:', 5);
    // Older versions noted the time a moment after the scan had finished.
    expect(groupScans([saved], [recent('C:', 5 + 1 / 3600)], null)[0].scans).toEqual([saved]);
  });

  it('has nothing to show before the first scan', () => {
    expect(groupScans([], [], 'C:')).toEqual([]);
  });
});

describe('the change since an earlier scan', () => {
  it('is counted from the scan before', () => {
    const scans = [scan('C:', 9), scan('C:', 5), scan('C:', 6)];
    expect(lastChange(scans, 0)).toEqual({ since: scans[1], bytes: 400 });
    expect(lastChange(scans, 1)).toEqual({ since: scans[2], bytes: -100 });
    expect(lastChange(scans, 2)).toBeNull();
    expect(totalChange(scans)).toEqual({ since: scans[2], bytes: 300 });
  });

  it('passes over scans whose size nobody knows', () => {
    const scans = [scan('C:', 9), scan('C:', 5, { bytes: null }), scan('C:', 3)];
    expect(lastChange(scans, 0)?.bytes).toBe(600);
    expect(lastChange(scans, 1)).toBeNull();
    expect(totalChange([scans[1], scans[2]])).toBeNull();
  });

  it('does not take another way of counting for growth', () => {
    const scans = [
      scan('C:', 9), scan('C:', 8, { method: 'Mft', bytes: 90_000 }), scan('C:', 7),
      scan('C:', 6, { method: 'Mft', bytes: 80_000 }), scan('C:', 5, { method: null }),
    ];
    expect(lastChange(scans, 0)?.since).toBe(scans[2]);
    expect(lastChange(scans, 1)).toEqual({ since: scans[3], bytes: 10_000 });
    // How the oldest one was made is not known, so it is taken for what it is compared with.
    expect(totalChange(scans)).toEqual({ since: scans[4], bytes: 400 });
    expect(totalChange(scans.slice(0, 4))).toEqual({ since: scans[2], bytes: 200 });
    expect(totalChange(scans.slice(0, 2))).toBeNull();
  });
});
