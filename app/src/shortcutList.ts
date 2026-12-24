/** The list of shortcuts: the table of the window, and the keys that the views handle themselves. */
import { create } from 'zustand';
import type { Chord } from './keys';
import { strings } from './strings';

/** Whether the list is on screen. */
export const useShortcutList = create<{ open: boolean }>()(() => ({ open: false }));

export interface ShortcutLine {
  label: string;
  keys: readonly Chord[];
}

export interface ShortcutGroup {
  title: string;
  lines: readonly ShortcutLine[];
}

const plain = (...names: string[]): Chord[] => names.map((key) => ({ key }));

/** The keys of the folder tree and of the map. `up` is what the table of the window has for it. */
const inFolders = (isMac: boolean, up: ShortcutLine): ShortcutGroup => ({
  title: strings.shortcutsInFolders,
  lines: [
    { label: strings.shortcutMove, keys: plain('ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight') },
    { label: strings.shortcutTenItems, keys: plain('PageUp', 'PageDown') },
    { label: strings.shortcutEndItems, keys: plain('Home', 'End') },
    { label: strings.shortcutTyped, keys: plain('A…Z') },
    { label: strings.shortcutOpenFolder, keys: plain('Enter') },
    up,
    { label: strings.addToDiscardPile, keys: plain('Delete') },
    {
      label: isMac ? strings.moveToTrash : strings.moveToRecycleBin,
      keys: isMac ? [{ key: 'Backspace', mod: true }] : [{ key: 'Delete', shift: true }],
    },
    ...(isMac ? [] : [{ label: strings.fileActionsLabel, keys: [{ key: 'F10', shift: true }] }]),
  ],
});

const inLists: ShortcutGroup = {
  title: strings.shortcutsInLists,
  lines: [
    { label: strings.shortcutRow, keys: plain('ArrowUp', 'ArrowDown') },
    { label: strings.shortcutTenRows, keys: plain('PageUp', 'PageDown') },
    { label: strings.shortcutEnds, keys: plain('Home', 'End') },
    { label: strings.shortcutSelect, keys: plain(' ') },
    { label: strings.shortcutSelectRange, keys: [{ key: ' ', shift: true }] },
  ],
};

interface Entry {
  id: string;
  label: string;
  windows: readonly Chord[];
  mac: readonly Chord[];
}

/** The groups of the list for one system; `table` holds the shortcuts of the window. */
export function shortcutGroups(table: readonly Entry[], isMac: boolean): ShortcutGroup[] {
  const lineOf = ({ label, windows, mac }: Entry): ShortcutLine => ({
    label,
    // Few keyboards have keys of their own for this.
    keys: (isMac ? mac : windows).filter(({ key }) => !key.startsWith('Browser')),
  });
  const up = table.filter(({ id }) => id === 'up').map(lineOf);
  return [
    { title: strings.shortcutsEverywhere, lines: table.filter(({ id }) => id !== 'up').map(lineOf) },
    inFolders(isMac, up[0]),
    inLists,
  ];
}
