import { useRef, useState, type KeyboardEvent, type MouseEvent, type WheelEvent } from 'react';
import { deleteKeyIntent, isContextMenuKey } from '../contextMenu';
import { useDiscardPile } from '../discardPile';
import { useFileActions } from '../fileActions';
import { MIDDLE, NOTHING, type ArrowKey, type MapShape } from '../mapShape';
import { joinPath } from '../names';
import { guardWritable } from '../readOnly';
import { useAppStore } from '../store';

/** Steps of the wheel, or of a swipe, that are closer together than this belong to one turn. */
const WHEEL_GAP_MS = 350;
/** Less than this is a finger that trembles. */
const WHEEL_MIN_PX = 3;

const ARROWS: readonly string[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

export interface Hover {
  i: number;
  /** The pointer in the window. */
  x: number;
  y: number;
  /** The middle of the map in the window. */
  middle: { x: number; y: number };
  /** Path of the folder that the item is in. */
  folder: string;
}

/**
 * What the pointer and the keys do on a map. `selected` is the index of the selected item,
 * `NOTHING` when it is not drawn. What it does not hand over goes on to the shortcuts.
 */
export function useMapInput(shape: MapShape | null, selected: number) {
  const [over, setOver] = useState<(Hover & { shape: MapShape }) | null>(null);
  /** The turn of the wheel that goes on: when it last moved, how far in all, and if it was heard. */
  const turn = useRef({ at: -Infinity, x: 0, y: 0, done: false });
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

  /** Index of what is under the pointer. */
  const under = (event: MouseEvent<HTMLElement>) => {
    const { left, top } = event.currentTarget.getBoundingClientRect();
    return shape?.at(event.clientX - left, event.clientY - top) ?? NOTHING;
  };

  const onMouseMove = (event: MouseEvent<HTMLElement>) => {
    const i = under(event);
    const path = openPath();
    // From the scanned location the middle of the sunburst leads nowhere.
    if (!shape || !path || i === NOTHING || (i === MIDDLE && path.length <= 1)) {
      setOver(null);
      return;
    }
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    const way = i === MIDDLE ? path : shape.way(i, path);
    setOver({
      shape,
      i,
      x: event.clientX,
      y: event.clientY,
      middle: { x: left + width / 2, y: top + height / 2 },
      folder: joinPath(way.slice(0, -1).map(({ name }) => name)),
    });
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
      onMouseMove,
      onMouseLeave: () => setOver(null),
      onClick: (event: MouseEvent<HTMLElement>) => {
        const i = under(event);
        if (i === MIDDLE) useAppStore.getState().goUp();
        else if (event.detail !== 2) select(i);
        else if (shape?.item(i)?.is_dir) enter(i);
        else comeCloser(i);
      },
      /** Selects what is under the pointer, then opens the menu. */
      onContextMenu: (event: MouseEvent<HTMLElement>) => {
        event.preventDefault();
        const i = under(event);
        select(i);
        openMenu(i, event.clientX, event.clientY);
      },
      onWheel: (event: WheelEvent<HTMLElement>) => {
        const now = performance.now();
        const before = now - turn.current.at <= WHEEL_GAP_MS ? turn.current : { x: 0, y: 0, done: false };
        const [x, y] = [before.x + event.deltaX, before.y + event.deltaY];
        // A swipe to the side means nothing here.
        const counts = !before.done && Math.abs(y) >= WHEEL_MIN_PX && Math.abs(y) > Math.abs(x);
        turn.current = { at: now, x, y, done: before.done || counts };
        if (!counts) return;
        if (y > 0) useAppStore.getState().goUp();
        else comeCloser(under(event));
      },
    },
  };
}
