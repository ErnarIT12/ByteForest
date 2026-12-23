import { describe, expect, it } from 'vitest';
import { AGE_LIMITS, ageStep, takenAt } from './age';

const DAY = 86_400_000;
const TAKEN = Date.UTC(2026, 5, 1, 12);
/** FILETIME of a file that was last changed `days` before the scan. */
const changed = (days: number) => (TAKEN - days * DAY) * 10_000 + 116_444_736_000_000_000;

describe('ageStep', () => {
  it('puts a file one step further with every limit it has outlasted', () => {
    expect(ageStep(changed(0), TAKEN)).toBe(0);
    AGE_LIMITS.forEach((limit, i) => {
      // Exactly at the limit counts like the search does: not yet older.
      expect(ageStep(changed(limit), TAKEN), `${limit} days`).toBe(i);
      expect(ageStep(changed(limit + 0.001), TAKEN), `over ${limit} days`).toBe(i + 1);
    });
    expect(ageStep(changed(40 * 365), TAKEN)).toBe(AGE_LIMITS.length);
  });

  it('takes a date after the scan for a new file', () => {
    expect(ageStep(changed(-400), TAKEN)).toBe(0);
  });

  it('knows no age without a date, or without the time of the scan', () => {
    for (const none of [0, -1, Number.NaN, Number.NEGATIVE_INFINITY]) expect(ageStep(none, TAKEN)).toBeNull();
    expect(ageStep(changed(10), null)).toBeNull();
  });
});

describe('takenAt', () => {
  it('is the end of the scan, or the time that the snapshot carries', () => {
    expect(takenAt({ kind: 'live', finished_unix_ms: 5 })).toBe(5);
    expect(takenAt({ kind: 'snapshot', created_unix_ms: 7 })).toBe(7);
    expect(takenAt({ kind: 'live' })).toBeNull();
  });
});
