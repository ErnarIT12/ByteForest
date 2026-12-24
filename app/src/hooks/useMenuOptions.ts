import { useMemo } from 'react';
import type { MenuOptions } from '../contextMenu';
import { useDiscardPile } from '../discardPile';
import { canChangeDisk } from '../snapshotsModel';
import { useAppStore } from '../store';

/** What decides about the actions for the node `id` of the shown result, besides the node itself. */
export function useMenuOptions(id: number | undefined): MenuOptions {
  const isMac = useAppStore((s) => s.isMac);
  const isRoot = useAppStore((s) => s.rootId === id);
  const readOnly = useAppStore((s) => !canChangeDisk(s.resultSource));
  const scanning = useAppStore((s) => s.scanning);
  const queued = useDiscardPile((s) => id !== undefined && s.idSet.has(id));
  const moving = useDiscardPile((s) => s.busy);
  return useMemo(
    () => ({ isMac, isRoot, queued, readOnly, scanning, moving }),
    [isMac, isRoot, queued, readOnly, scanning, moving],
  );
}
