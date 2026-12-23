import type { MapColorMode } from '../api';
import { strings } from '../strings';
import { useSettingsStore } from './useSettings';

/** What the colors of the map can tell: the folder, the type or the age of a file. */
export const COLOR_MODES: readonly { mode: MapColorMode; name: string }[] = [
  { mode: 'depth', name: strings.colorModeFolders },
  { mode: 'category', name: strings.colorModeTypes },
  { mode: 'age', name: strings.colorModeAge },
];

export function setTreemapColorMode(value: MapColorMode): void {
  void useSettingsStore.getState().update({ map_color_mode: value });
}

export function useTreemapColorMode(): MapColorMode {
  return useSettingsStore((s) => s.settings.map_color_mode);
}
