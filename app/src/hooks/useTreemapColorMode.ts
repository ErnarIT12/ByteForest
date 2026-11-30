import type { MapColorMode } from '../api';
import { useSettingsStore } from './useSettings';

/** `depth`: colour by top-level folder; `category`: colour files by file type. */
export type ColorMode = MapColorMode;

export function getTreemapColorMode(): ColorMode {
  return useSettingsStore.getState().settings.map_color_mode;
}

export function setTreemapColorMode(value: ColorMode): void {
  void useSettingsStore.getState().update({ map_color_mode: value });
}

export function useTreemapColorMode(): ColorMode {
  return useSettingsStore((s) => s.settings.map_color_mode);
}
