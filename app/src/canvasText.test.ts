import { describe, expect, it } from 'vitest';
import { fitName, fitSize } from './canvasText';

/** Every character is 10 pixels wide. */
const ctx = { measureText: (text: string) => ({ width: text.length * 10 }) as TextMetrics };

describe('text on the maps', () => {
  it('cuts a name at its end, or leaves it out', () => {
    expect(fitName(ctx, 'holiday.zip', 110)).toBe('holiday.zip');
    expect(fitName(ctx, 'holiday.zip', 60)).toBe('holid…');
    expect(fitName(ctx, 'holiday.zip', 15)).toBe('');
  });

  it('never cuts through the middle of a character', () => {
    // Two units each.
    expect(fitName(ctx, '🌲🌲🌲', 40)).toBe('🌲…');
    expect(fitName(ctx, '🌲🌲🌲', 50)).toBe('🌲🌲…');
  });

  it('spells out what would turn a name around', () => {
    expect(fitName(ctx, 'photo\u202Egnp.exe', 1000)).toBe('photo[U+202E]gnp.exe');
  });

  it('never cuts a size: it leaves out the decimal or all of it', () => {
    const size = 290 * 1024 ** 2;
    expect(fitSize(ctx, size, 80)).toBe('290.0 MB');
    expect(fitSize(ctx, size, 79)).toBe('290 MB');
    expect(fitSize(ctx, size, 59)).toBe('');
  });
});
