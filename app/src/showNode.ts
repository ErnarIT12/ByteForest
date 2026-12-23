/** The way from an item in a list to the same item on the map and in the folder tree. */
import { locateNode } from './api';
import { useAppStore } from './store';

/** The id of the folder tree. */
export const TREE_ID = 'folder-tree';

/** Lets the keyboard go on in the folder tree, as soon as that is on screen. */
export function focusTree(): void {
  requestAnimationFrame(() => document.getElementById(TREE_ID)?.focus({ preventScroll: true }));
}

/** Selects `id` of the result `scanId` on the map and in the folder tree, and goes on there. */
export async function showNode(scanId: number, id: number): Promise<void> {
  const steps = await locateNode(scanId, id);
  if (useAppStore.getState().resultScanId !== scanId) return;
  useAppStore.getState().revealSearchResult(scanId, steps);
  focusTree();
}
