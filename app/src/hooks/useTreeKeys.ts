import { useRef, type KeyboardEvent } from 'react';
import { deleteKeyIntent, isContextMenuKey } from '../contextMenu';
import { useDiscardPile } from '../discardPile';
import { useFileActions } from '../fileActions';
import type { FolderTree } from '../folderTree';
import { guardWritable } from '../readOnly';
import { useAppStore } from '../store';
import type { Row } from '../treeModel';
import { itemRow, rowAfter } from '../treeNav';
import { findTyped, typeKey, type Typed } from '../typeAhead';

interface Tree {
  tree: Pick<FolderTree, 'model' | 'setExpanded' | 'loadEnd'>;
  rows: Row[];
  scanId: number;
  /** Row of every loaded item. */
  rowOf: ReadonlyMap<number, number>;
  /** Selects an item and brings it into view, now or as soon as its row is there. */
  onMove(id: number): void;
  onActivate(id: number): void;
}

/** What the keys do in the folder tree: move, open, find by name, ask for the menu, delete. */
export function useTreeKeys({ tree, rows, scanId, rowOf, onMove, onActivate }: Tree) {
  const { model, setExpanded, loadEnd } = tree;
  const typed = useRef<Typed | null>(null);
  /** Counts the keys. A way to the end that still loads gives way to the next one, or to a click. */
  const keys = useRef(0);

  const toEnd = async (key: number) => {
    const { selectedId } = useAppStore.getState();
    const isOver = () => keys.current !== key || useAppStore.getState().selectedId !== selectedId;
    await loadEnd(isOver);
    const now = model.rows();
    const last = now[itemRow(now, now.length - 1, -1)];
    if (!isOver() && last?.kind === 'node') onMove(last.id);
  };

  return (event: KeyboardEvent<HTMLDivElement>) => {
    const key = (keys.current += 1);
    const { selectedId } = useAppStore.getState();
    const target = selectedId !== null && rowOf.has(selectedId) ? selectedId : null;
    if (isContextMenuKey(event)) {
      if (target === null) return;
      event.preventDefault();
      const { left, top, bottom } = (document.getElementById(`tree-row-${target}`) ?? event.currentTarget)
        .getBoundingClientRect();
      void useFileActions.getState().openMenu(scanId, target, left + 32, bottom, top);
      return;
    }
    const intent = deleteKeyIntent(event);
    if (intent) {
      // Delete only queues; Shift+Delete asks before moving to the Recycle Bin / Trash.
      if (target === null || target === model.rootId) return;
      event.preventDefault();
      if (!guardWritable()) return;
      if (intent === 'queue') useDiscardPile.getState().add([target]);
      else void useFileActions.getState().requestTrash(scanId, target);
      return;
    }
    // With other keys held down the arrows go through the history of folders.
    if (event.altKey || event.ctrlKey || event.metaKey) return;

    const cursor = cursorRow(rowOf);
    const at = rows[cursor];
    const id = at?.kind === 'node' ? at.id : null;
    const entry = id === null ? undefined : model.get(id);
    const moveTo = (row: number) => {
      const next = rows[row];
      if (next?.kind === 'node') onMove(next.id);
    };

    const nextTyped = typeKey(typed.current, event.key, event.timeStamp);
    const row = rowAfter(rows, cursor, event.key);
    if (row !== null) {
      moveTo(row);
    } else if (event.key === 'End') {
      void toEnd(key);
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft' || event.key === 'Enter') {
      if (!entry || id === null) return;
      // The place of the keyboard is not selected yet.
      if (id !== target) moveTo(cursor);
      else if (event.key === 'Enter') onActivate(id);
      else if (event.key === 'ArrowLeft') {
        if (entry.expanded) setExpanded(id, false);
        else if (entry.parent !== null) onMove(entry.parent);
      } else if (!entry.expanded) setExpanded(id, true);
      else if (entry.children.length > 0) moveTo(cursor + 1);
    } else if (nextTyped) {
      const nameOf = (i: number) => {
        const r = rows[i];
        return r.kind === 'node' ? model.get(r.id)!.node.name : null;
      };
      moveTo(findTyped(rows.length, nameOf, cursor, nextTyped.text));
    } else return;
    typed.current = nextTyped;
    event.preventDefault();
  };
}

/**
 * Row of the keyboard: the selected item, or, when it is not in the list (not loaded or
 * collapsed away), its deepest visible ancestor on the last way to an item, then the open
 * folder. After a removal that left nothing selected, the folder the item was in: the next
 * arrow key goes on there, but the folder is not selected and so not a target itself.
 */
function cursorRow(rowOf: ReadonlyMap<number, number>): number {
  const { selectedId, focusId, reveal, invalidation } = useAppStore.getState();
  const places = selectedId === null ? [invalidation?.parentId ?? null]
    : [selectedId, ...[...(reveal?.path ?? [])].reverse(), focusId];
  for (const id of places) {
    const row = id === null ? undefined : rowOf.get(id);
    if (row !== undefined) return row;
  }
  return -1;
}
