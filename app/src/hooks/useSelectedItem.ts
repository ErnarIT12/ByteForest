import { useEffect, useState } from 'react';
import { nodeDetails, type NodeDetails } from '../api';
import { useAppStore } from '../store';

/** How long to wait for the item; without it the rest is of use as well. */
const PATIENCE_MS = 150;

export interface SelectedItem {
  scanId: number;
  details: NodeDetails;
}

function selected(): { scanId: number; id: number } | null {
  const { resultView, resultScanId, selectedId } = useAppStore.getState();
  return resultView === 'map' && resultScanId !== null && selectedId !== null
    ? { scanId: resultScanId, id: selectedId }
    : null;
}

/** What was selected on the map at first: undefined until it is known, null when it was nothing. */
export function useSelectedItem(): SelectedItem | null | undefined {
  const [at] = useState(selected);
  const [item, setItem] = useState<SelectedItem | null | undefined>(at === null ? null : undefined);

  useEffect(() => {
    if (at === null) return;
    let wanted = true;
    const settle = (found: SelectedItem | null) => {
      if (wanted) setItem(found);
      wanted = false;
    };
    const timer = window.setTimeout(() => settle(null), PATIENCE_MS);
    nodeDetails(at.scanId, at.id).then(
      (details) => settle({ scanId: at.scanId, details }),
      () => settle(null),
    );
    return () => {
      wanted = false;
      window.clearTimeout(timer);
    };
  }, [at]);

  return item;
}
