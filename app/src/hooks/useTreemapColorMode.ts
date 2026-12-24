import { create } from 'zustand';
import type { MapColorMode } from '../api';
import type { ActiveMapColorMode } from '../mapColors';
import { clearHighlight } from '../mapHighlight';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { useSettingsStore } from './useSettings';

/** What the colors of the map can tell: the folder, the type or the age of a file. */
export const COLOR_MODES: readonly { mode: MapColorMode; name: string }[] = [
  { mode: 'depth', name: strings.colorModeFolders },
  { mode: 'category', name: strings.colorModeTypes },
  { mode: 'age', name: strings.colorModeAge },
];

/** Transient map color mode offered only while comparing with a snapshot. */
export const DIFF_COLOR_MODE = { mode: 'diff', name: strings.colorModeChanges } as const;

const useDiffColorMode = create<{ active: boolean }>(() => ({ active: false }));

// Leave Changes mode and clear its legend filter once the snapshot comparison ends.
useAppStore.subscribe((state, prev) => {
  if (state.baseline === null && prev.baseline !== null) {
    useDiffColorMode.setState({ active: false });
    clearHighlight('diff');
  }
});

export function setTreemapColorMode(value: ActiveMapColorMode): void {
  if (value === 'diff') {
    if (useAppStore.getState().baseline !== null) useDiffColorMode.setState({ active: true });
    return;
  }
  useDiffColorMode.setState({ active: false });
  void useSettingsStore.getState().update({ map_color_mode: value });
}

export function useTreemapColorMode(): ActiveMapColorMode {
  const saved = useSettingsStore((s) => s.settings.map_color_mode);
  const comparing = useAppStore((s) => s.baseline !== null);
  const diffActive = useDiffColorMode((s) => s.active);
  return comparing && diffActive ? 'diff' : saved;
}
