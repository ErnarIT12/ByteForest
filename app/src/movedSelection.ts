/** What becomes of the selection when items have gone to the Recycle Bin or Trash. */
import { locateNode } from './api';
import { useAppStore } from './store';

/**
 * Whether the item that is selected in the result `scanId` went along when `moved` did. To be
 * asked after the move: until then the user can select something else.
 */
export async function isSelectionGone(scanId: number, moved: ReadonlySet<number>): Promise<boolean> {
  for (;;) {
    const { selectedId } = useAppStore.getState();
    if (selectedId === null) return false;
    if (moved.has(selectedId)) return true;
    // It can have been somewhere in a folder that was moved.
    const isThere = await locateNode(scanId, selectedId).then(() => true, () => false);
    if (useAppStore.getState().selectedId === selectedId) return !isThere;
  }
}
