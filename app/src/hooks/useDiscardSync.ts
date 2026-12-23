import { useEffect } from 'react';
import { useDiscardPile } from '../discardPile';
import { useAppStore } from '../store';

/** Keeps the pile tied to the shown scan result and pruned after every change of the tree. */
export function useDiscardSync(): void {
  const resultScanId = useAppStore((s) => s.resultScanId);
  const generation = useAppStore((s) => s.generation);
  useEffect(() => {
    useDiscardPile.getState().bindScan(resultScanId);
  }, [resultScanId]);
  useEffect(() => {
    void useDiscardPile.getState().refresh();
  }, [generation]);
}
