import { useRef, useState, type KeyboardEvent, type MouseEvent, type WheelEvent } from 'react';
import { deleteKeyIntent, isContextMenuKey } from '../contextMenu';
import { useDiscardPile } from '../discardPile';
import { useFileActions } from '../fileActions';
import { MIDDLE, NOTHING, type ArrowKey, type MapShape } from '../mapShape';
import { guardWritable } from '../readOnly';
import { useAppStore } from '../store';

/** Wheel steps closer together than this count as one. */
const WHEEL_GAP_MS = 350;

const ARROWS: readonly string[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

export interface Hover {
  i: number;
  /** The pointer, in CSS pixels from the corner of the map. */
  x: number;
  y: number;
}

/**
 * What the pointer and the keys do on a map. `selected` is the index of the selected item,
 * `NOTHING` when it is not drawn. What it does not hand over goes on to the shortcuts.
 */
export function useMapInput(shape: MapShape | null, selected: number) {
  const [over, setOver] = useState<(Hover & { shape: MapShape }) | null>(null);
  const lastWheel = useRef(0);
  // What was under the pointer says nothing about another drawing.
  const hover: Hover | null = over?.shape === shape ? over : null;

  /** The way to the folder that is drawn, or null when that is not the open one any more. */
  const openPath = () => {
    const { focusPath } = useAppStore.getState();
    return shape && focusPath[focusPath.length - 1]?.id === shape.rootId ? focusPath : null;
  };
  const select = (i: number) => {
    const path = openPath();
    if (shape?.item(i) && path) useAppStore.getState().revealNode(shape.way(i, path).map(({ id }) => id));
  };
  const enter = (i: number) => {
    const path = openPath();
    const item = shape?.item(i);
    if (shape && item?.is_dir && path) useAppStore.getState().setFocus(item.id, shape.way(i, path));
  };
  /** Opens the folder of the open one that an item is in or is. What is selected in it stays so. */
  const comeCloser = (i: number) => {
    const path = openPath();
    const item = shape?.item(i);
    if (!shape || !item || !path) return;
    const folder = shape.way(i, path).slice(0, path.length + 1);
    if (folder[path.length].id === item.id && !item.is_dir) return;
    const kept = shape.item(selected) ? shape.way(selected, path) : [];
    useAppStore.getState().setFocus(folder[path.length].id, folder);
    if (kept.length > folder.length && kept[path.length].id === folder[path.length].id) {
      useAppStore.getState().revealNode(kept.map(({ id }) => id));
    }
  };
  const openMenu = (i: number, x: number, y: number) => {
    const item = shape?.item(i);
    const { resultScanId } = useAppStore.getState();
    if (item && resultScanId !== null) void useFileActions.getState().openMenu(resultScanId, item.id, x, y);
  };

  const pointIn = (event: MouseEvent<HTMLElement>) => {
    const { left, top } = event.currentTarget.getBoundingClientRect();
    const [x, y] = [event.clientX - left, event.clientY - top];
    return { i: shape?.at(x, y) ?? NOTHING, x, y };
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) return;
    const item = shape?.item(selected);
    if (isContextMenuKey(event)) {
      event.preventDefault();
      if (!shape || !item) return;
      const { left, top } = event.currentTarget.getBoundingClientRect();
      const { x, y } = shape.middle(selected);
      openMenu(selected, left + x, top + y);
      return;
    }
    const intent = deleteKeyIntent(event);
    if (intent) {
      // Delete only queues; Shift+Delete asks before moving to the Recycle Bin / Trash.
      const { resultScanId } = useAppStore.getState();
      if (!item || resultScanId === null) return;
      event.preventDefault();
      if (!guardWritable()) return;
      if (intent === 'queue') useDiscardPile.getState().add([item.id]);
      else void useFileActions.getState().requestTrash(resultScanId, item.id);
      return;
    }
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key === 'Escape') useAppStore.getState().goUp();
    else if (ARROWS.includes(event.key)) {
      // A selection that is not drawn counts as none.
      if (shape) select(shape.next(item ? selected : NOTHING, event.key as ArrowKey));
    } else if (event.key === 'Enter') {
      if (item) enter(selected);
      else if (shape) select(shape.next(NOTHING, 'ArrowDown'));
    } else return;
    event.preventDefault();
  };

  return {
    hover,
    props: {
      onKeyDown,
      onMouseMove: (event: MouseEvent<HTMLElement>) => {
        const at = pointIn(event);
        const idle = at.i === NOTHING || (at.i === MIDDLE && useAppStore.getState().focusPath.length <= 1);
        setOver(idle || !shape ? null : { shape, ...at });
      },
      onMouseLeave: () => setOver(null),
      onClick: (event: MouseEvent<HTMLElement>) => {
        const { i } = pointIn(event);
        if (i === MIDDLE) useAppStore.getState().goUp();
        else if (event.detail !== 2) select(i);
        else if (shape?.item(i)?.is_dir) enter(i);
        else comeCloser(i);
      },
      /** Selects what is under the pointer, then opens the menu. */
      onContextMenu: (event: MouseEvent<HTMLElement>) => {
        event.preventDefault();
        const { i } = pointIn(event);
        select(i);
        openMenu(i, event.clientX, event.clientY);
      },
      onWheel: (event: WheelEvent<HTMLElement>) => {
        if (event.deltaY === 0) return;
        const now = performance.now();
        const within = now - lastWheel.current <= WHEEL_GAP_MS;
        lastWheel.current = now;
        if (within) return;
        if (event.deltaY > 0) useAppStore.getState().goUp();
        else comeCloser(pointIn(event).i);
      },
    },
  };
}
