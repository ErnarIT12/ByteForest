import { describe, expect, it } from 'vitest';
import { CATEGORY_METALS, categoryColor, FOLDER_METALS, treemapColor } from './metals';
import { mixSrgb } from './contrast';

describe('map metals', () => {
  it('maps file types to the same seven metals in both themes', () => {
    expect(CATEGORY_METALS).toEqual({
      diskimage: 'steel', video: 'copper', archive: 'brass', media: 'bronze',
      codebuild: 'pewter', system: 'slate', other: 'gunmetal',
    });
    expect(categoryColor('dark', 'video', 'file')).toBe('#8a5642');
    expect(categoryColor('light', 'video', 'file')).toBe('#ddb5a4');
  });

  it('repeats the ordered folder metals after eight branches', () => {
    expect(FOLDER_METALS).toEqual(['steel', 'copper', 'brass', 'bronze', 'pewter', 'slate', 'gunmetal', 'titanium']);
    for (const theme of ['dark', 'light'] as const) {
      FOLDER_METALS.forEach((_, slot) =>
        expect(treemapColor(theme, slot, 1, 'file')).toBe(treemapColor(theme, slot + 8, 1, 'file')));
    }
  });

  it('tones descendants from their own metal and bounds the deepest tone', () => {
    expect(treemapColor('dark', 1, 2, 'file')).toBe(mixSrgb('#000000', '#8a5642', 3));
    expect(treemapColor('light', 1, 3, 'file')).toBe(mixSrgb('#ffffff', '#ddb5a4', 6));
    expect(treemapColor('dark', 4, 100, 'file')).toBe(treemapColor('dark', 4, 7, 'file'));
  });
});
