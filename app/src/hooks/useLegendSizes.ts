import { useEffect, useState } from 'react';
import { folderBreakdown, type MapColorMode } from '../api';
import { useAppStore } from '../store';

/** Bytes by entry of the legend, without an entry for what is not known. */
export type LegendSizes = Readonly<Record<string, number>>;

const UNKNOWN: LegendSizes = {};

async function sizesIn(mode: MapColorMode, scanId: number, folder: number): Promise<LegendSizes> {
  if (mode !== 'category') return UNKNOWN;
  const { categories } = await folderBreakdown(scanId, folder, 1);
  return Object.fromEntries(categories.map(({ category, bytes }) => [category, bytes]));
}

/** How much the open folder has of everything in the legend. */
export function useLegendSizes(mode: MapColorMode): LegendSizes {
  const scanId = useAppStore((s) => s.resultScanId);
  const folder = useAppStore((s) => s.focusId);
  const generation = useAppStore((s) => s.generation);
  const [found, setFound] = useState<{ mode: MapColorMode; sizes: LegendSizes } | null>(null);
  useEffect(() => {
    if (scanId === null || folder === null) return;
    let alive = true;
    sizesIn(mode, scanId, folder).catch(() => UNKNOWN).then((sizes) => {
      if (alive) setFound({ mode, sizes });
    });
    return () => { alive = false; };
  }, [mode, scanId, folder, generation]);
  // Those of the last folder stay until the next ones are there.
  return found?.mode === mode ? found.sizes : UNKNOWN;
}
