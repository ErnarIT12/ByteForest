import { describe, expect, it } from 'vitest';
import {
  CATEGORIES,
  CATEGORY_METALS,
  FOLDER_METALS,
  MAP_PALETTES,
  categoryColor,
  treemapColor,
} from './metals';
import { mixSrgb } from './contrast';

const saturation = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  return Math.max(r, g, b) - Math.min(r, g, b);
};

describe('map metals', () => {
  it('maps file types to the same seven metals in both themes', () => {
    expect(CATEGORY_METALS).toEqual({
      diskimage: 'steel', video: 'copper', archive: 'brass', media: 'bronze',
      codebuild: 'pewter', system: 'slate', other: 'gunmetal',
    });
    expect(categoryColor('dark', 'video', 'file')).toBe('#8a5642');
    expect(categoryColor('light', 'video', 'file')).toBe('#ddb5a4');
  });

  it('repeats the ordered folder slots after eight branches in every map palette', () => {
    expect(FOLDER_METALS).toEqual(['steel', 'copper', 'brass', 'bronze', 'pewter', 'slate', 'gunmetal', 'titanium']);
    for (const palette of MAP_PALETTES) {
      for (const theme of ['dark', 'light'] as const) {
        FOLDER_METALS.forEach((_, slot) =>
          expect(treemapColor(theme, slot, 1, 'file', palette)).toBe(
            treemapColor(theme, slot + 8, 1, 'file', palette),
          ));
      }
    }
  });

  it('gives every category a distinct fill in every palette and keeps monochrome near-achromatic', () => {
    for (const palette of MAP_PALETTES) {
      for (const theme of ['dark', 'light'] as const) {
        const fills = CATEGORIES.map((c) => categoryColor(theme, c, 'file', palette));
        expect(new Set(fills).size, `${palette} ${theme}`).toBe(CATEGORIES.length);
        if (palette === 'monochrome') {
          for (const fill of fills) {
            expect(saturation(fill), `${theme} monochrome ${fill}`).toBeLessThanOrEqual(16);
          }
        }
      }
    }
  });

  it('tones descendants from their own metal and bounds the deepest tone', () => {
    expect(treemapColor('dark', 1, 2, 'file')).toBe(mixSrgb('#000000', '#8a5642', 3));
    expect(treemapColor('light', 1, 3, 'file')).toBe(mixSrgb('#ffffff', '#ddb5a4', 6));
    expect(treemapColor('dark', 4, 100, 'file')).toBe(treemapColor('dark', 4, 7, 'file'));
  });
});
