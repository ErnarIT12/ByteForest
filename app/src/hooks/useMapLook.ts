import { useMemo } from 'react';
import { takenAt } from '../age';
import type { MapLook } from '../mapColors';
import { useMapHighlight } from '../mapHighlight';
import { useAppStore } from '../store';
import { useEffectiveTheme, useMapPalette } from './useSettings';
import { useTreemapColorMode } from './useTreemapColorMode';

/** How the map is colored now; the same object until something of it changes. */
export function useMapLook(): MapLook {
  const theme = useEffectiveTheme();
  const palette = useMapPalette();
  const mode = useTreemapColorMode();
  const taken = useAppStore((s) => takenAt(s.resultSource));
  const only = useMapHighlight((s) => s[mode]);
  return useMemo(() => ({ theme, palette, mode, taken, only }), [theme, palette, mode, taken, only]);
}
