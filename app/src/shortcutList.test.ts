import { describe, expect, it } from 'vitest';
import { deleteKeyIntent, isContextMenuKey } from './contextMenu';
import { chordText, isPressed, type Chord } from './keys';
import { rowForKey } from './rowKeys';
import { shortcutGroups } from './shortcutList';
import { SHORTCUTS, shortcut } from './shortcuts';
import { strings } from './strings';

const [windows, mac] = [false, true].map((isMac) => shortcutGroups(SHORTCUTS, isMac));
const keysOf = (groups: typeof windows, label: string): readonly Chord[] =>
  groups.flatMap(({ lines }) => lines).find((line) => line.label === label)?.keys ?? [];

/** The event that pressing `chord` causes. */
const eventOf = ({ key, mod = false, shift = false }: Chord, isMac: boolean) =>
  ({ key, shiftKey: shift, ctrlKey: mod && !isMac, metaKey: mod && isMac, altKey: false, repeat: false });

describe('the list of shortcuts', () => {
  it('has every shortcut of the window, with the keys of the system', () => {
    for (const { label, id } of SHORTCUTS) {
      expect(keysOf(windows, label)[0]).toEqual(shortcut(id).windows[0]);
      expect(keysOf(mac, label)[0]).toEqual(shortcut(id).mac[0]);
    }
  });

  it('leaves out keys that few keyboards have', () => {
    expect(keysOf(windows, strings.back).map((chord) => chordText(chord, false))).toEqual(['Alt+←']);
  });

  it('names nothing twice', () => {
    for (const groups of [windows, mac]) {
      const labels = groups.flatMap(({ lines }) => lines.map(({ label }) => label));
      expect(new Set(labels).size).toBe(labels.length);
    }
  });

  it('tells the keys that the tree and the map really take', () => {
    const queue = strings.addToDiscardPile;
    expect(deleteKeyIntent(eventOf(keysOf(windows, queue)[0], false))).toBe('queue');
    expect(deleteKeyIntent(eventOf(keysOf(mac, queue)[0], true))).toBe('queue');
    expect(deleteKeyIntent(eventOf(keysOf(windows, strings.moveToRecycleBin)[0], false))).toBe('trash');
    expect(deleteKeyIntent(eventOf(keysOf(mac, strings.moveToTrash)[0], true))).toBe('trash');
    expect(isContextMenuKey(eventOf(keysOf(windows, strings.fileActionsLabel)[0], false))).toBe(true);
    expect(keysOf(mac, strings.fileActionsLabel)).toEqual([]);
  });

  it('tells the keys that move through lists', () => {
    const { lines } = windows[2];
    const moves = lines.slice(0, 3).flatMap(({ keys }) => keys.map(({ key }) => rowForKey(key, 20, 100)));
    expect(moves).toEqual([19, 21, 10, 30, 0, 99]);
  });

  it('is opened with its own shortcut', () => {
    const help = shortcut('help');
    const press = { key: 'F1', code: 'F1', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
    expect(help.windows.some((chord) => isPressed(press, chord, false))).toBe(true);
    expect(help.mac.some((chord) => isPressed(press, chord, true))).toBe(true);
  });
});
