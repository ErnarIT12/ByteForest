import { describe, expect, it } from 'vitest';
import {
  canChangeDisk,
  canOpenSnapshot,
  compareDisabledReason,
  formatRelativeTime,
  formatSince,
  isOnScreen,
  moveBlockedReason,
  sameScanTarget,
  type ResultContext,
} from './snapshotsModel';

const NOW = Date.UTC(2026, 10, 24, 12, 0, 0);

const scan = (target: string, finished_unix_ms: number) => ({ target, finished_unix_ms });

describe('formatRelativeTime', () => {
  it('uses minutes, hours and days', () => {
    expect(formatRelativeTime(NOW - 5_000, NOW)).toBe('just now');
    expect(formatRelativeTime(NOW - 5 * 60_000, NOW)).toBe('5 min ago');
    expect(formatRelativeTime(NOW - 2 * 3_600_000 - 1000, NOW)).toBe('2 h ago');
    expect(formatRelativeTime(NOW - 3 * 86_400_000, NOW)).toBe('3 d ago');
  });

  it('shows a date for old snapshots and tolerates a clock in the future', () => {
    expect(formatRelativeTime(NOW - 40 * 86_400_000, NOW)).toMatch(/2026/);
    expect(formatRelativeTime(NOW + 60_000, NOW)).toBe('just now');
    expect(formatRelativeTime(Number.NaN, NOW)).toBe('');
  });
});

describe('formatSince', () => {
  it('gives the time of the same day and the date of another', () => {
    const noon = new Date(2026, 10, 24, 12, 0).getTime();
    expect(formatSince(new Date(2026, 10, 24, 9, 5).getTime(), noon)).toBe('09:05 AM');
    expect(formatSince(new Date(2026, 10, 23, 23, 59).getTime(), noon)).toBe('Nov 23, 2026');
    // Whatever stands in a damaged file.
    expect(formatSince(9e18, noon)).toBe('');
  });
});

describe('enable and disable rules', () => {
  const live: ResultContext = {
    scanning: false,
    resultScanId: 4,
    resultTarget: 'C:',
    resultSource: { kind: 'live' },
  };

  it('allows comparing a live result of the same target', () => {
    expect(compareDisabledReason(live, scan('C:', 1))).toBeNull();
    expect(compareDisabledReason(live, scan('c:', 1))).toBeNull();
  });

  it('refuses while scanning, without a result, for other targets and for snapshot views', () => {
    expect(compareDisabledReason({ ...live, scanning: true }, scan('C:', 1))).not.toBeNull();
    expect(compareDisabledReason({ ...live, resultScanId: null, resultTarget: null }, scan('C:', 1))).not.toBeNull();
    expect(compareDisabledReason(live, scan('D:', 1))).not.toBeNull();
    expect(
      compareDisabledReason({ ...live, resultSource: { kind: 'snapshot', created_unix_ms: 1 } }, scan('C:', 2)),
    ).not.toBeNull();
  });

  it('does not compare a scan with itself', () => {
    const shown: ResultContext = { ...live, resultSource: { kind: 'live', finished_unix_ms: 500 } };
    expect(isOnScreen(shown, scan('c:', 500))).toBe(true);
    expect(compareDisabledReason(shown, scan('c:', 500))).toBe('This is the scan on screen.');
    expect(isOnScreen(shown, scan('C:', 400))).toBe(false);
    expect(compareDisabledReason(shown, scan('C:', 400))).toBeNull();
    // Another place, scanned in the same moment.
    expect(isOnScreen(shown, scan('D:', 500))).toBe(false);
  });

  it('knows an opened snapshot again', () => {
    const opened: ResultContext = { ...live, resultSource: { kind: 'snapshot', created_unix_ms: 500 } };
    expect(isOnScreen(opened, scan('C:', 500))).toBe(true);
    expect(isOnScreen({ ...opened, resultTarget: null }, scan('C:', 500))).toBe(false);
  });

  it('opens snapshots only while no scan runs', () => {
    expect(canOpenSnapshot({ scanning: false })).toBe(true);
    expect(canOpenSnapshot({ scanning: true })).toBe(false);
  });

  it('allows changing the disk only from a live result', () => {
    expect(canChangeDisk({ kind: 'live' })).toBe(true);
    expect(canChangeDisk({ kind: 'snapshot', created_unix_ms: 1 })).toBe(false);
  });

  it('says why nothing can be moved right now', () => {
    expect(moveBlockedReason(live)).toBeNull();
    expect(moveBlockedReason({ ...live, scanning: true })).toMatch(/^A scan is running\./);
    const snapshot: ResultContext = { ...live, resultSource: { kind: 'snapshot', created_unix_ms: 1 } };
    expect(moveBlockedReason(snapshot)).toMatch(/snapshot/);
    expect(moveBlockedReason({ ...snapshot, scanning: true })).toMatch(/snapshot/);
  });

  it('compares targets without regard to case', () => {
    expect(sameScanTarget('C:\\Users', 'c:\\users')).toBe(true);
    expect(sameScanTarget('C:', 'D:')).toBe(false);
  });
});
