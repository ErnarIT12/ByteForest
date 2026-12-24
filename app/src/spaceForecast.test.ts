import { describe, expect, it } from 'vitest';
import type { VolumeSummary } from './api';
import { driveOf, forecastOf } from './spaceForecast';

const GB = 1024 ** 3;
const drive = (over: Partial<VolumeSummary>): VolumeSummary => ({
  label: '', fs: 'NTFS', total: 100 * GB, free: 40 * GB, ...over,
});

describe('driveOf', () => {
  const windows = [drive({ letter: 'C' }), drive({ letter: 'D' })];
  const mac = [
    drive({ path: '/Users/me', total: 0, free: 0 }),
    drive({ path: '/' }),
    drive({ path: '/Volumes/Work' }),
  ];

  it('finds the drive of a scanned drive or folder on Windows', () => {
    expect(driveOf(windows, 'D:')).toBe(windows[1]);
    expect(driveOf(windows, 'c:\\Users\\me')).toBe(windows[0]);
  });

  it('finds the closest volume above a folder elsewhere', () => {
    expect(driveOf(mac, '/')).toBe(mac[1]);
    expect(driveOf(mac, '/Users/me')).toBe(mac[1]);
    expect(driveOf(mac, '/Volumes/Work')).toBe(mac[2]);
    expect(driveOf(mac, '/Volumes/Work/film')).toBe(mac[2]);
    // Another volume whose name only begins alike.
    expect(driveOf(mac, '/Volumes/Workshop')).toBe(mac[1]);
  });

  it('knows none for a place on a drive that is not listed, or without a list', () => {
    expect(driveOf(windows, 'E:\\data')).toBeNull();
    expect(driveOf(windows, '\\\\server\\share')).toBeNull();
    expect(driveOf(null, 'C:')).toBeNull();
    expect(driveOf(windows, null)).toBeNull();
  });
});

describe('forecastOf', () => {
  it('adds what goes to what is free', () => {
    expect(forecastOf(drive({}), 10 * GB)).toEqual({ free: 50 * GB, stays: 0.5, goes: 0.1, tight: false });
  });

  it('never frees more than is in use', () => {
    expect(forecastOf(drive({ free: 95 * GB }), 10 * GB)).toEqual({ free: 100 * GB, stays: 0, goes: 0.05, tight: false });
    // A drive that says it has more free than it can hold.
    expect(forecastOf(drive({ free: 120 * GB }), GB)).toEqual({ free: 100 * GB, stays: 0, goes: 0, tight: false });
  });

  it('is tight only if the drive stays nearly full', () => {
    expect(forecastOf(drive({ free: 5 * GB }), 2 * GB).tight).toBe(true);
    expect(forecastOf(drive({ free: 5 * GB }), 6 * GB).tight).toBe(false);
  });
});
