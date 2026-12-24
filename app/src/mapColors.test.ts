import { describe, expect, it } from 'vitest';
import { mixSrgb } from './contrast';
import { isDimmed, slotPicker, tileColors as colorsOn, type MapLook, type Tile } from './mapColors';
import { FOLDER_METALS, ageColor, categoryColor, diffColor, treemapColor } from './metals';

const DAY = 86_400_000;
const TAKEN = Date.UTC(2026, 5, 1);
const daysOld = (days: number) => (TAKEN - days * DAY) * 10_000 + 116_444_736_000_000_000;

const BACKGROUND = '#0d0e10';
const tileColors = (look: MapLook) => colorsOn(look, BACKGROUND);
const look = (mode: MapLook['mode'], more: Partial<MapLook> = {}): MapLook =>
  ({ theme: 'dark', palette: 'metals', taken: TAKEN, only: new Set(), mode, ...more });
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

  it('colors files and folders by diff tone and leaves unchanged tiles neutral', () => {
    const diff = (status: 'added' | 'grown' | 'shrunk' | 'unchanged') =>
      ({ status, base: status === 'added' ? null : 10, delta: status === 'shrunk' ? -5 : 5, removed: null });
    const color = tileColors(look('diff', { theme: 'light', palette: 'high_contrast' }));
    expect(color(file({ diff: diff('added') }), 0, 'file')).toBe(diffColor('light', 'added', 'file', 'high_contrast'));
    expect(color(file({ diff: diff('grown') }), 0, 'file')).toBe(diffColor('light', 'grown', 'file', 'high_contrast'));
    expect(color({ ...folder, diff: diff('shrunk') }, 0, 'header')).toBe(diffColor('light', 'shrunk', 'header', 'high_contrast'));
    expect(color(file({ diff: diff('unchanged') }), 0, 'file')).toBe(diffColor('light', null, 'file', 'high_contrast'));
    expect(color(folder, 0, 'dirFill')).toBe(diffColor('light', null, 'dirFill', 'high_contrast'));
  });
});

describe('what the legend singles out', () => {
  const only = (...entries: string[]) => ({ only: new Set(entries) });

  it('keeps its colors while all else fades into the background', () => {
    const color = tileColors(look('category', only('video', 'media')));
    const plain = tileColors(look('category'));
    for (const category of ['video', 'media'] as const) {
      expect(color(file({ category }), 0, 'file')).toBe(plain(file({ category }), 0, 'file'));
    }
    // All other files have one color, so that only what is singled out has its own.
    const faded = mixSrgb(categoryColor('dark', null, 'file'), BACKGROUND, 25);
    expect(color(file({ category: 'archive' }), 0, 'file')).toBe(faded);
    expect(color(file({ category: 'other' }), 0, 'file')).toBe(faded);
    for (const role of ['dirFill', 'dirStroke', 'header'] as const) {
      expect(color(folder, 0, role)).toBe(mixSrgb(categoryColor('dark', null, role), BACKGROUND, 25));
    }
  });

  it('can be an age, or that none is known', () => {
    const old = look('age', only('3'));
    expect(isDimmed(old, file())).toBe(false);
    expect(isDimmed(old, file({ modified: daysOld(3) }))).toBe(true);
    expect(isDimmed(old, file({ modified: 0 }))).toBe(true);
    expect(isDimmed(look('age', only('unknown')), file({ modified: 0 }))).toBe(false);
    expect(tileColors(old)(file(), 0, 'file')).toBe(ageColor('dark', 3, 'file'));
  });

  it('never is what has no type, such as the merged rest of a folder', () => {
    const rest = file({ category: null, modified: 0 });
    expect(isDimmed(look('category', only('other')), rest)).toBe(true);
    expect(isDimmed(look('age', only('unknown')), rest)).toBe(true);
    // Without a choice nothing fades.
    expect(isDimmed(look('category'), rest)).toBe(false);
  });

  it('filters files and folders by diff tone in Changes mode', () => {
    const diff = (status: 'added' | 'grown' | 'shrunk' | 'unchanged') =>
      ({ status, base: status === 'added' ? null : 10, delta: status === 'shrunk' ? -5 : 5, removed: null });
    const shrunkOnly = look('diff', only('shrunk'));
    expect(isDimmed(shrunkOnly, file({ diff: diff('shrunk') }))).toBe(false);
    expect(isDimmed(shrunkOnly, { ...folder, diff: diff('shrunk') })).toBe(false);
    expect(isDimmed(shrunkOnly, file({ diff: diff('grown') }))).toBe(true);
    expect(isDimmed(shrunkOnly, { ...folder, diff: diff('added') })).toBe(true);
    expect(isDimmed(shrunkOnly, file({ diff: diff('unchanged') }))).toBe(true);
    expect(isDimmed(shrunkOnly, file())).toBe(true);
    expect(isDimmed(look('diff'), file())).toBe(false);
  });
});

describe('slotPicker', () => {
  const metals = (...names: string[]) => {
    const pick = slotPicker();
    return names.map((name) => FOLDER_METALS[pick({ name, is_dir: true })]);
  };
  const names = Array.from({ length: 60 }, (_, i) => `folder ${i}`);

  it('gives the seven largest folders a metal each, and none of them that of loose files', () => {
    const first = metals(...names.slice(0, 7));
    expect(new Set(first).size).toBe(7);
    expect(first).not.toContain('gunmetal');
  });

  it('never gives two folders in a row the same metal, however many there are', () => {
    const all = metals(...names);
    all.slice(1).forEach((metal, i) => expect(metal).not.toBe(all[i]));
    // All metals are in use to the same extent.
    const uses = FOLDER_METALS.map((metal) => all.filter((m) => m === metal).length);
    expect(uses.filter(Boolean)).toHaveLength(7);
    expect(Math.max(...uses) - Math.min(...uses.filter(Boolean))).toBeLessThanOrEqual(1);
  });

  it('goes by the name: a folder keeps its metal when a larger one is gone', () => {
    const [first] = metals('Photos');
    const [other] = names.filter((name) => metals(name)[0] !== first);
    expect(metals(other, 'Photos')[1]).toBe(first);
    // Only one that wanted the same metal had to take another.
    const [same] = names.filter((name) => metals(name)[0] === first);
    expect(metals(same, 'Photos')[1]).not.toBe(first);
  });

  it('gives files that lie in the open folder itself the neutral metal', () => {
    const pick = slotPicker();
    expect(FOLDER_METALS[pick({ name: 'Photos', is_dir: false })]).toBe('gunmetal');
    // They take no metal away from a folder.
    expect(FOLDER_METALS[pick({ name: 'Photos', is_dir: true })]).toBe(metals('Photos')[0]);
  });
});
