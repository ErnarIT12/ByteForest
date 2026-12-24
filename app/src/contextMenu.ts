/** Pure helpers behind the context menu: layout, keyboard movement and the menu contents. */
import type { NodeDetails } from './api';
import { strings } from './strings';

/** Gap kept between the menu and the window edge, CSS pixels. */
export const MENU_MARGIN = 8;

/**
 * Top-left corner for a menu opened at (`x`, `y`), kept fully inside the viewport. `above` is
 * the top of what opened it: a menu that does not fit below ends there and leaves it uncovered,
 * so that the second press of a double click does not choose an entry.
 */
export function clampMenuPosition(
  x: number,
  y: number,
  width: number,
  height: number,
  viewWidth: number,
  viewHeight: number,
  above?: number,
): { left: number; top: number } {
  const fit = (pos: number, size: number, view: number) =>
    Math.max(MENU_MARGIN, Math.min(pos, view - size - MENU_MARGIN));
  const fitsBelow = y + height + MENU_MARGIN <= viewHeight;
  const fitsAbove = above !== undefined && above - height >= MENU_MARGIN;
  return {
    left: fit(x, width, viewWidth),
    top: !fitsBelow && fitsAbove ? above - height : fit(y, height, viewHeight),
  };
}

export type MenuKey = 'ArrowDown' | 'ArrowUp' | 'Home' | 'End';

/**
 * Index of the enabled entry to focus after `key`, starting from `current` (-1 for none).
 * Arrow keys wrap around; returns -1 when nothing is enabled.
 */
export function nextEnabledIndex(enabled: boolean[], current: number, key: MenuKey): number {
  const n = enabled.length;
  if (!enabled.some(Boolean)) return -1;
  if (key === 'Home') return enabled.indexOf(true);
  if (key === 'End') return enabled.lastIndexOf(true);
  const step = key === 'ArrowDown' ? 1 : -1;
  let i = current < 0 && step < 0 ? n : current;
  for (let k = 0; k < n; k += 1) {
    i = (i + step + n) % n;
    if (enabled[i]) return i;
  }
  return -1;
}

export type MenuAction =
  | 'open'
  | 'findDupes'
  | 'reveal'
  | 'copy'
  | 'exportReport'
  | 'discardAdd'
  | 'discardRemove'
  | 'trash'
  | 'snapshotSave'
  | 'snapshotCompare'
  | 'snapshotStop'
  | 'snapshotRowOpen'
  | 'snapshotRowCompare'
  | 'snapshotRowDelete';

export interface MenuItem<Action = MenuAction> {
  type: 'item';
  action: Action;
  label: string;
  disabled: boolean;
  danger: boolean;
  /** Tooltip; explains why an entry is disabled. */
  title?: string;
}

export type MenuEntry<Action = MenuAction> =
  | { type: 'separator' }
  /** A line of text that explains the entries above it. */
  | { type: 'note'; text: string }
  | MenuItem<Action>;

/** What the entries for a node depend on besides the node itself. */
export interface MenuOptions {
  isMac: boolean;
  isRoot: boolean;
  /** Turns "Add to Discard Pile" into "Remove from Discard Pile". */
  queued?: boolean;
  /** A snapshot is shown. */
  readOnly?: boolean;
  scanning?: boolean;
  /** The Discard Pile is being moved. */
  moving?: boolean;
}

/**
 * The entries for one node. The root cannot be trashed or queued, so it gets neither entry;
 * for a protected place, a snapshot or what has no path both are disabled and a note says why.
 * While a scan runs only the trash has to wait, and while the Discard Pile is moved both.
 */
export function buildMenuEntries(details: NodeDetails, opts: MenuOptions): MenuEntry[] {
  const pathBased = !details.has_native_path;
  // A snapshot view never changes the disk.
  const readOnly = opts.readOnly === true;
  const blocked = readOnly
    ? strings.snapshotReadOnly
    : details.protected ? strings.protectedReason[details.protected] : pathBased ? strings.noNativePath : null;
  const waits = opts.moving ? strings.moveRunning : null;
  const cannotMove = blocked || waits || (opts.scanning ? strings.scanRunning : null);
  const cannotQueue = (!opts.queued && blocked) || waits;
  const entries: MenuEntry[] = [];
  if (details.node.is_dir) {
    entries.push(
      { type: 'item', action: 'open', label: strings.openFolder, disabled: false, danger: false },
      {
        type: 'item',
        action: 'findDupes',
        label: strings.findDupesHere,
        disabled: readOnly,
        danger: false,
        title: readOnly ? strings.snapshotReadOnly : undefined,
      },
    );
  }
  entries.push(
    {
      type: 'item',
      action: 'reveal',
      label: opts.isMac ? strings.showInFinder : strings.showInExplorer,
      disabled: pathBased,
      danger: false,
    },
    { type: 'item', action: 'copy', label: strings.copyPath, disabled: pathBased, danger: false },
  );
  if (details.node.is_dir) {
    entries.push({ type: 'item', action: 'exportReport', label: strings.exportReport, disabled: false, danger: false });
  }
  if (!opts.isRoot) {
    entries.push(
      { type: 'separator' },
      {
        type: 'item',
        action: opts.queued ? 'discardRemove' : 'discardAdd',
        label: opts.queued ? strings.removeFromDiscardPile : strings.addToDiscardPile,
        disabled: !!cannotQueue,
        danger: false,
        title: cannotQueue || undefined,
      },
      {
        type: 'item',
        action: 'trash',
        label: `${opts.isMac ? strings.moveToTrash : strings.moveToRecycleBin}…`,
        disabled: !!cannotMove,
        danger: true,
        title: cannotMove || undefined,
      },
    );
    if (cannotMove) entries.push({ type: 'note', text: cannotMove });
  }
  return entries;
}

/** Those `entries` of a node that deserve a button of their own beside the menu. */
export function mainEntries(entries: readonly MenuEntry[]): MenuItem[] {
  const pick = (...actions: MenuAction[]) =>
    entries.filter((entry): entry is MenuItem => entry.type === 'item' && actions.includes(entry.action));
  const moves = pick('discardAdd', 'discardRemove', 'trash');
  return moves.length > 0 ? moves : pick('reveal', 'exportReport');
}

/** The entries of the menu of a saved scan. The reasons say why something is not to be had now. */
export function buildSnapshotRowEntries(opts: { openReason: string | null; compareReason: string | null }): MenuEntry[] {
  const item = (action: MenuAction, label: string, reason: string | null): MenuEntry => ({
    type: 'item', action, label, disabled: reason !== null, danger: false, title: reason ?? undefined,
  });
  return [
    item('snapshotRowOpen', strings.snapshotOpen, opts.openReason),
    item('snapshotRowCompare', strings.compareHint, opts.compareReason),
    { type: 'separator' },
    { type: 'item', action: 'snapshotRowDelete', label: strings.scanDelete, disabled: false, danger: true },
  ];
}

/** The entries of the Snapshots menu; "Stop comparing" is only offered while comparing. */
export function buildSnapshotEntries(opts: { comparing: boolean }): MenuEntry[] {
  const item = (action: MenuAction, label: string): MenuEntry => ({
    type: 'item',
    action,
    label,
    disabled: false,
    danger: false,
  });
  const entries = [
    item('snapshotSave', strings.snapshotSave),
    item('snapshotCompare', strings.snapshotCompare),
  ];
  if (opts.comparing) entries.push({ type: 'separator' }, item('snapshotStop', strings.snapshotStop));
  return entries;
}

/**
 * What a Delete key press on a focused item means: `queue` adds it to the Discard Pile (no
 * deletion), Shift+Delete asks to move it to the Recycle Bin / Trash right away, and so does
 * Cmd+Backspace, as in the Finder: many Macs have no Delete key. A held key means nothing:
 * every item takes a press of its own.
 */
export function deleteKeyIntent(e: {
  key: string;
  shiftKey: boolean;
  repeat?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
}): 'queue' | 'trash' | null {
  if (e.repeat || e.ctrlKey || e.altKey) return null;
  if (e.metaKey) return e.key === 'Backspace' && !e.shiftKey ? 'trash' : null;
  if (e.key !== 'Delete') return null;
  return e.shiftKey ? 'trash' : 'queue';
}

/** Whether the key event asks for a context menu from the keyboard (Shift+F10 or Menu key). */
export function isContextMenuKey(e: { key: string; shiftKey: boolean; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean }): boolean {
  if (e.ctrlKey || e.altKey || e.metaKey) return false;
  return e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey);
}
