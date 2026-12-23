/** Which color a tile of the treemap or a segment of the sunburst has. */
import { ageStep } from './age';
import type { MapColorMode, MapPalette, Rect } from './api';
import { ageColor, categoryColor, treemapColor, type Role, type Theme } from './metals';

/** How the map is colored. */
export interface MapLook {
  theme: Theme;
  palette: MapPalette;
  /** What the colors tell. */
  mode: MapColorMode;
  /** When the result was taken, in ms since 1970. */
  taken: number | null;
}

export type Tile = Pick<Rect, 'category' | 'depth' | 'modified'>;

/**
 * The colors of one picture, by tile, palette slot of its top-level folder and part of the
 * tile. Its thousands of tiles share a few dozen colors, each of which is mixed only once.
 */
export function tileColors({ theme, palette, mode, taken }: MapLook) {
  const mixed = new Map<string, string>();
  const once = (key: string, mix: () => string): string => {
    let color = mixed.get(key);
    if (color === undefined) {
      color = mix();
      mixed.set(key, color);
    }
    return color;
  };
  return (tile: Tile, slot: number, role: Role): string => {
    switch (mode) {
      case 'depth':
        return once(`${slot}|${tile.depth}|${role}`, () => treemapColor(theme, slot, tile.depth, role, palette));
      case 'category':
        return once(`${tile.category}|${role}`, () => categoryColor(theme, tile.category, role, palette));
      case 'age': {
        const step = ageStep(tile.modified, taken);
        return once(`${step}|${role}`, () => ageColor(theme, step, role, palette));
      }
    }
  };
}
