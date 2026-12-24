import { create } from 'zustand';
import type { ActiveMapColorMode } from './mapColors';

const NOTHING: ReadonlySet<string> = new Set();

/** Entries of the legend that are singled out on both maps, by what their colors tell. */
export const useMapHighlight = create<Record<ActiveMapColorMode, ReadonlySet<string>>>()(() => ({
  depth: NOTHING,
  category: NOTHING,
  age: NOTHING,
  diff: NOTHING,
}));

/** Singles out `entry` as well, or no longer. */
export function toggleHighlight(mode: ActiveMapColorMode, entry: string): void {
  useMapHighlight.setState((s) => {
    const next = new Set(s[mode]);
    if (!next.delete(entry)) next.add(entry);
    return { [mode]: next };
  });
}

/** Clears all singled-out entries for `mode`. */
export function clearHighlight(mode: ActiveMapColorMode): void {
  useMapHighlight.setState({ [mode]: NOTHING });
}
