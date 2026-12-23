import { useEffect } from 'react';
import { useDiscardPile } from '../discardPile';
import { canChangeDisk } from '../snapshotsModel';
import { useAppStore } from '../store';

/** Keeps the pile tied to the shown scan result and pruned after every change of the tree. */
export function useDiscardSync(): void {
  const resultScanId = useAppStore((s) => s.resultScanId);
  const location = useAppStore((s) => (canChangeDisk(s.resultSource) ? s.resultTarget : null));
  const generation = useAppStore((s) => s.generation);
  useEffect(() => {
    useDiscardPile.getState().bindScan(resultScanId, location);
  }, [resultScanId, location]);
  useEffect(() => {
    void useDiscardPile.getState().refresh();
  }, [generation]);
}
