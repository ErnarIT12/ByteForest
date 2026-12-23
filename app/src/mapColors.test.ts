import { describe, expect, it } from 'vitest';
import { tileColors, type MapLook, type Tile } from './mapColors';
import { ageColor, categoryColor, treemapColor } from './metals';

const DAY = 86_400_000;
const TAKEN = Date.UTC(2026, 5, 1);
const daysOld = (days: number) => (TAKEN - days * DAY) * 10_000 + 116_444_736_000_000_000;

const look = (mode: MapLook['mode'], more: Partial<MapLook> = {}): MapLook =>
  ({ theme: 'dark', palette: 'metals', taken: TAKEN, mode, ...more });
const file = (more: Partial<Tile> = {}): Tile =>
  ({ category: 'video', depth: 2, modified: daysOld(1000), ...more });
const folder: Tile = { category: null, depth: 1, modified: 0 };

describe('tileColors', () => {
  it('tells folders apart by their place, whatever is in them', () => {
    const color = tileColors(look('depth'));
    expect(color(file(), 3, 'file')).toBe(treemapColor('dark', 3, 2, 'file'));
    expect(color(file({ category: 'archive', modified: 0 }), 3, 'file')).toBe(color(file(), 3, 'file'));
    expect(color(folder, 3, 'dirFill')).toBe(treemapColor('dark', 3, 1, 'dirFill'));
  });

  it('tells types apart wherever the files are', () => {
    const color = tileColors(look('category', { theme: 'light', palette: 'high_contrast' }));
    expect(color(file(), 0, 'file')).toBe(categoryColor('light', 'video', 'file', 'high_contrast'));
    expect(color(file({ depth: 9, modified: 0 }), 5, 'file')).toBe(color(file(), 0, 'file'));
    expect(color(file({ category: 'archive' }), 0, 'file')).not.toBe(color(file(), 0, 'file'));
    expect(color(folder, 0, 'header')).toBe(categoryColor('light', null, 'header', 'high_contrast'));
  });

  it('tells ages apart as of the time of the scan, not of today', () => {
    const color = tileColors(look('age'));
    expect(color(file(), 0, 'file')).toBe(ageColor('dark', 3, 'file'));
    expect(color(file({ category: 'archive', depth: 7 }), 4, 'file')).toBe(color(file(), 0, 'file'));
    expect(color(file({ modified: daysOld(3) }), 0, 'file')).toBe(ageColor('dark', 0, 'file'));
    const earlier = tileColors(look('age', { taken: TAKEN - 900 * DAY }));
    expect(earlier(file(), 0, 'file')).toBe(ageColor('dark', 0, 'file'));
  });

  it('gives neither folders nor files without a date an age', () => {
    const color = tileColors(look('age'));
    const none = ageColor('dark', null, 'file');
    expect(color(file({ modified: 0 }), 0, 'file')).toBe(none);
    expect(tileColors(look('age', { taken: null }))(file(), 0, 'file')).toBe(none);
    // A folder has a date as well, but that one tells when something was put into it.
    expect(color({ ...folder, modified: daysOld(1000) }, 0, 'dirFill')).toBe(ageColor('dark', null, 'dirFill'));
  });
});
