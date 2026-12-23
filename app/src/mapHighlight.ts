import { create } from 'zustand';
import type { MapColorMode } from './api';

const NOTHING: ReadonlySet<string> = new Set();

/** Entries of the legend that are singled out on both maps, by what their colors tell. */
export const useMapHighlight = create<Record<MapColorMode, ReadonlySet<string>>>()(() => ({
  depth: NOTHING,
  category: NOTHING,
  age: NOTHING,
}));

/** Singles out `entry` as well, or no longer. */
export function toggleHighlight(mode: MapColorMode, entry: string): void {
  useMapHighlight.setState((s) => {
    const next = new Set(s[mode]);
    if (!next.delete(entry)) next.add(entry);
    return { [mode]: next };
  });
}
