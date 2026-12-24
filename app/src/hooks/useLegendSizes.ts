import { useEffect, useState } from 'react';
import { AGE_LIMITS } from '../age';
import { folderAges, folderBreakdown } from '../api';
import { AGE_UNKNOWN, type ActiveMapColorMode } from '../mapColors';
import { useAppStore } from '../store';

/** Bytes by entry of the legend, without an entry for what is not known. */
export type LegendSizes = Readonly<Record<string, number>>;

const UNKNOWN: LegendSizes = {};

/** How much the folder `node` has of everything in the legend of `mode`. */
export async function sizesIn(mode: ActiveMapColorMode, scanId: number, node: number): Promise<LegendSizes> {
  switch (mode) {
    case 'depth':
    case 'diff':
      return UNKNOWN;
    case 'category': {
      const { categories } = await folderBreakdown(scanId, node, 1);
      return Object.fromEntries(categories.map(({ category, bytes }) => [category, bytes]));
    }
    case 'age': {
      const { steps, unknown } = await folderAges(scanId, node, AGE_LIMITS);
      return Object.fromEntries([...steps.entries(), [AGE_UNKNOWN, unknown]]);
    }
  }
}

/** How much the open folder has of everything in the legend. */
export function useLegendSizes(mode: ActiveMapColorMode): LegendSizes {
  const scanId = useAppStore((s) => s.resultScanId);
  const folder = useAppStore((s) => s.focusId);
  const generation = useAppStore((s) => s.generation);
  const [found, setFound] = useState<{ mode: ActiveMapColorMode; sizes: LegendSizes } | null>(null);
  useEffect(() => {
    if (scanId === null || folder === null) return;
    let alive = true;
    // The legend also tells the colors without any sizes.
    sizesIn(mode, scanId, folder).catch(() => UNKNOWN).then((sizes) => {
      if (alive) setFound({ mode, sizes });
    });
    return () => { alive = false; };
  }, [mode, scanId, folder, generation]);
  // Those of the last folder stay until the next ones are there.
  return found?.mode === mode ? found.sizes : UNKNOWN;
}
