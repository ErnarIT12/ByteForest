/** Which color a tile of the treemap or a segment of the sunburst has. */
import { ageStep } from './age';
import type { MapColorMode, MapPalette, Rect } from './api';
import { FOLDER_METALS, ageColor, categoryColor, fadedColor, treemapColor, type Role, type Theme } from './metals';

/** How the map is colored. */
export interface MapLook {
  theme: Theme;
  palette: MapPalette;
  /** What the colors tell. */
  mode: MapColorMode;
  /** When the result was taken, in ms since 1970. */
  taken: number | null;
  /** Entries of the legend that are singled out, or none of them. */
  only: ReadonlySet<string>;
}

export type Tile = Pick<Rect, 'category' | 'depth' | 'modified'>;

/** The entry of the legend for files without a date. Those with one have that of their `ageStep`. */
export const AGE_UNKNOWN = 'unknown';

/** Whether a file fades because the legend singles out others. */
export function isDimmed({ mode, taken, only }: MapLook, { category, modified }: Tile): boolean {
  if (only.size === 0) return false;
  // The merged rest of a folder has no type. Nobody can tell whether it is meant.
  if (category === null) return true;
  return !only.has(mode === 'age' ? String(ageStep(modified, taken) ?? AGE_UNKNOWN) : category);
}

/**
 * The colors of one picture, by tile, palette slot of its top-level folder and part of the
 * tile. Its thousands of tiles share a few dozen colors, each of which is mixed only once.
 */
export function tileColors(look: MapLook, background: string) {
  const { theme, palette, mode, taken, only } = look;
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
    if (only.size > 0 && (role !== 'file' || isDimmed(look, tile))) {
      return once(role, () => fadedColor(theme, role, palette, background));
    }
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

/** Slot of the files that lie in the open folder itself: the metal of what has no other. */
const LOOSE_SLOT = FOLDER_METALS.indexOf('gunmetal');
const FOLDER_SLOTS = FOLDER_METALS.map((_, slot) => slot).filter((slot) => slot !== LOOSE_SLOT);

/** FNV-1a, which spreads names that differ in one letter. */
function hashOf(name: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < name.length; i += 1) hash = Math.imul(hash ^ name.charCodeAt(i), 0x01000193);
  return hash >>> 0;
}

/**
 * Hands out the palette slots of what lies in the open folder, asked for from the largest on.
 * A folder has the metal that its name stands for, or the next one that fewer folders have. So
 * it looks the same in both maps, after something else was removed and in the next scan.
 */
export function slotPicker(): (item: Pick<Rect, 'name' | 'is_dir'>) => number {
  const uses = FOLDER_SLOTS.map(() => 0);
  let last = -1;
  return ({ name, is_dir }) => {
    if (!is_dir) return LOOSE_SLOT;
    const least = Math.min(...uses);
    let at = hashOf(name) % uses.length;
    // The folder before this one is likely its neighbour.
    while (uses[at] > least || at === last) at = (at + 1) % uses.length;
    uses[at] += 1;
    last = at;
    return FOLDER_SLOTS[at];
  };
}
