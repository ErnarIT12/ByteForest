import { describe, expect, it } from 'vitest';
import type { NodeDetails } from './api';
import {
  buildMenuEntries,
  buildSnapshotRowEntries,
  deleteKeyIntent,
  buildSnapshotEntries,
  clampMenuPosition,
  isContextMenuKey,
  mainEntries,
  nextEnabledIndex,
} from './contextMenu';

const details = (isDir: boolean, native = true): NodeDetails => ({
  node: {
    id: 3, name: 'x', size: 1, alloc: 1, files: 1, dirs: 0, is_dir: isDir,
    has_children: isDir, mtime: 0, percent_of_parent: 0,
  },
  path: '/files/x',
  has_native_path: native,
  protected: null,
  incomplete: false,
  in_cloud: false,
});

describe('clampMenuPosition', () => {
  it('keeps a menu that fits where it was opened', () => {
    expect(clampMenuPosition(100, 120, 200, 150, 800, 600)).toEqual({ left: 100, top: 120 });
  });
  it('pulls a menu back from the right and bottom edges', () => {
    expect(clampMenuPosition(790, 590, 200, 150, 800, 600)).toEqual({ left: 592, top: 442 });
  });
  it('never goes past the top-left margin, even in a tiny window', () => {
    expect(clampMenuPosition(-5, -5, 500, 500, 100, 100)).toEqual({ left: 8, top: 8 });
  });
  it('opens above a button that has no room for it below', () => {
    expect(clampMenuPosition(700, 560, 200, 150, 800, 600, 528)).toEqual({ left: 592, top: 378 });
    expect(clampMenuPosition(100, 120, 200, 150, 800, 600, 88)).toEqual({ left: 100, top: 120 });
  });
  it('covers the button only when there is no room above it either', () => {
    expect(clampMenuPosition(100, 190, 200, 180, 800, 200, 158)).toEqual({ left: 100, top: 12 });
    // Above it the menu would touch the edge of the window.
    expect(clampMenuPosition(100, 190, 200, 150, 800, 200, 154)).toEqual({ left: 100, top: 42 });
  });
});

describe('nextEnabledIndex', () => {
  const enabled = [true, false, true, true];
  it('skips disabled entries and wraps', () => {
    expect(nextEnabledIndex(enabled, 0, 'ArrowDown')).toBe(2);
    expect(nextEnabledIndex(enabled, 3, 'ArrowDown')).toBe(0);
    expect(nextEnabledIndex(enabled, 0, 'ArrowUp')).toBe(3);
    expect(nextEnabledIndex(enabled, -1, 'ArrowDown')).toBe(0);
    expect(nextEnabledIndex(enabled, -1, 'ArrowUp')).toBe(3);
  });
  it('Home and End pick the first and last enabled entry', () => {
    expect(nextEnabledIndex([false, true, true, false], 2, 'Home')).toBe(1);
    expect(nextEnabledIndex([false, true, true, false], 1, 'End')).toBe(2);
  });
  it('returns -1 when nothing is enabled', () => {
    expect(nextEnabledIndex([false, false], 0, 'ArrowDown')).toBe(-1);
  });
});

describe('buildMenuEntries', () => {
  const actions = (entries: ReturnType<typeof buildMenuEntries>) =>
    entries.map((e) => (e.type === 'item' ? e.action : '-'));

  it('offers open and findDupes only for folders and trash last as a danger item', () => {
    expect(actions(buildMenuEntries(details(true), { isMac: false, isRoot: false }))).toEqual([
      'open', 'findDupes', 'reveal', 'copy', 'exportReport', '-', 'discardAdd', 'trash',
    ]);
    const file = buildMenuEntries(details(false), { isMac: false, isRoot: false });
    expect(actions(file)).toEqual(['reveal', 'copy', '-', 'discardAdd', 'trash']);
    expect(file.at(-1)).toMatchObject({ danger: true, label: 'Move to Recycle Bin…' });
  });
  it('uses platform wording', () => {
    const mac = buildMenuEntries(details(false), { isMac: true, isRoot: false });
    expect(mac.map((e) => (e.type === 'item' ? e.label : ''))).toContain('Show in Finder');
    expect(mac.at(-1)).toMatchObject({ label: 'Move to Trash…' });
  });
  it('toggles the Discard Pile entry for queued nodes', () => {
    const entries = buildMenuEntries(details(false), { isMac: false, isRoot: false, queued: true });
    expect(actions(entries)).toEqual(['reveal', 'copy', '-', 'discardRemove', 'trash']);
    expect(entries.find((e) => e.type === 'item' && e.action === 'discardRemove')).toMatchObject({
      label: 'Remove from cleanup',
      disabled: false,
      danger: false,
    });
  });
  it('never offers to trash or queue the root', () => {
    expect(actions(buildMenuEntries(details(true), { isMac: false, isRoot: true }))).toEqual([
      'open', 'findDupes', 'reveal', 'copy', 'exportReport',
    ]);
  });
  it('disables path based entries without a native path but keeps open', () => {
    const entries = buildMenuEntries(details(true, false), { isMac: false, isRoot: false });
    const disabled = entries.flatMap((e) => (e.type === 'item' && e.disabled ? [e.action] : []));
    expect(disabled).toEqual(['reveal', 'copy', 'discardAdd', 'trash']);
    expect(entries.at(-1)).toEqual({ type: 'note', text: 'This entry has no usable filesystem path.' });
  });
});

describe('mainEntries', () => {
  const labels = (options: Parameters<typeof buildMenuEntries>[1]) =>
    mainEntries(buildMenuEntries(details(true), options)).map(({ label }) => label);
  it('are what frees space, in the words of the menu', () => {
    expect(labels({ isMac: false, isRoot: false })).toEqual(['Add to cleanup', 'Move to Recycle Bin…']);
    expect(labels({ isMac: true, isRoot: false, queued: true })).toEqual(['Remove from cleanup', 'Move to Trash…']);
  });
  it('are others for the scanned location, which stays where it is', () => {
    expect(labels({ isMac: false, isRoot: true })).toEqual(['Show in Explorer', 'Export report…']);
  });
});

describe('protected places', () => {
  const blocked = { ...details(true), protected: 'system' as const };
  it('disables queueing and trashing and says why', () => {
    const entries = buildMenuEntries(blocked, { isMac: false, isRoot: false });
    const disabled = entries.flatMap((e) => (e.type === 'item' && e.disabled ? [e.action] : []));
    expect(disabled).toEqual(['discardAdd', 'trash']);
    expect(entries.at(-1)).toEqual({
      type: 'note',
      text: 'Part of the operating system, so it stays in place.',
    });
  });
  it('still lets a queued item leave the queue', () => {
    const entries = buildMenuEntries(blocked, { isMac: false, isRoot: false, queued: true });
    expect(entries.find((e) => e.type === 'item' && e.action === 'discardRemove')).toMatchObject({
      disabled: false,
    });
  });
});

describe('while a scan runs', () => {
  it('still fills the queue but moves nothing yet, and says why', () => {
    const entries = buildMenuEntries(details(true), { isMac: false, isRoot: false, scanning: true });
    const disabled = entries.flatMap((e) => (e.type === 'item' && e.disabled ? [e.action] : []));
    expect(disabled).toEqual(['trash']);
    expect(entries.at(-1)).toEqual({
      type: 'note',
      text: 'A scan is running. Stop it or wait for it to finish first.',
    });
  });
  it('names the lasting reason when there is one', () => {
    const entries = buildMenuEntries(
      { ...details(true), protected: 'system' },
      { isMac: false, isRoot: false, scanning: true },
    );
    expect(entries.at(-1)).toMatchObject({ text: expect.stringContaining('operating system') });
  });
});

describe('while the items of the list are being moved', () => {
  it('neither changes the list nor moves anything else, and says why', () => {
    for (const queued of [false, true]) {
      const entries = buildMenuEntries(details(true), { isMac: false, isRoot: false, moving: true, queued });
      const disabled = entries.flatMap((e) => (e.type === 'item' && e.disabled ? [e.action] : []));
      expect(disabled).toEqual([queued ? 'discardRemove' : 'discardAdd', 'trash']);
      expect(entries.at(-1)).toEqual({ type: 'note', text: 'Items are being moved. Wait for that to finish first.' });
    }
  });
});

describe('deleteKeyIntent', () => {
  it('queues on Delete and asks to trash on Shift+Delete', () => {
    expect(deleteKeyIntent({ key: 'Delete', shiftKey: false })).toBe('queue');
    expect(deleteKeyIntent({ key: 'Delete', shiftKey: true })).toBe('trash');
  });
  it('ignores a held key, so one press never removes several items', () => {
    expect(deleteKeyIntent({ key: 'Delete', shiftKey: true, repeat: true })).toBeNull();
    expect(deleteKeyIntent({ key: 'Delete', shiftKey: false, repeat: true })).toBeNull();
  });
  it('asks to trash on Cmd+Backspace too, since many Macs have no Delete key', () => {
    const press = { key: 'Backspace', shiftKey: false, metaKey: true };
    expect(deleteKeyIntent(press)).toBe('trash');
    expect(deleteKeyIntent({ ...press, repeat: true })).toBeNull();
    expect(deleteKeyIntent({ ...press, shiftKey: true })).toBeNull();
    expect(deleteKeyIntent({ ...press, altKey: true })).toBeNull();
  });
  it('ignores other keys and modified Delete', () => {
    expect(deleteKeyIntent({ key: 'Backspace', shiftKey: false })).toBeNull();
    expect(deleteKeyIntent({ key: 'Delete', shiftKey: false, ctrlKey: true })).toBeNull();
    expect(deleteKeyIntent({ key: 'Delete', shiftKey: false, metaKey: true })).toBeNull();
  });
});

describe('isContextMenuKey', () => {
  it('accepts the Menu key and Shift+F10 only', () => {
    expect(isContextMenuKey({ key: 'ContextMenu', shiftKey: false })).toBe(true);
    expect(isContextMenuKey({ key: 'F10', shiftKey: true })).toBe(true);
    expect(isContextMenuKey({ key: 'F10', shiftKey: false })).toBe(false);
    expect(isContextMenuKey({ key: 'F10', shiftKey: true, ctrlKey: true })).toBe(false);
  });
});

describe('buildSnapshotEntries', () => {
  const actions = (comparing: boolean) =>
    buildSnapshotEntries({ comparing }).flatMap((e) => (e.type === 'item' ? [e.action] : []));

  it('offers save and compare', () => {
    expect(actions(false)).toEqual(['snapshotSave', 'snapshotCompare']);
  });

  it('adds stop comparing only while comparing', () => {
    expect(actions(true)).toEqual(['snapshotSave', 'snapshotCompare', 'snapshotStop']);
  });

  it('never disables an entry', () => {
    expect(buildSnapshotEntries({ comparing: true }).every((e) => e.type !== 'item' || !e.disabled)).toBe(true);
  });
});

describe('read-only snapshot view', () => {
  it('disables queueing, trashing, and findDupes with the reason, but keeps copy and reveal', () => {
    const entries = buildMenuEntries(details(true), { isMac: false, isRoot: false, readOnly: true });
    const byAction = (action: string) =>
      entries.find((e) => e.type === 'item' && e.action === action);
    expect(byAction('findDupes')).toMatchObject({
      disabled: true,
      title: 'This view is a snapshot; rescan to make changes.',
    });
    expect(byAction('discardAdd')).toMatchObject({
      disabled: true,
      title: 'This view is a snapshot; rescan to make changes.',
    });
    expect(byAction('trash')).toMatchObject({ disabled: true });
    expect(byAction('open')).toMatchObject({ disabled: false });
    expect(byAction('copy')).toMatchObject({ disabled: false });
    expect(byAction('reveal')).toMatchObject({ disabled: false });
  });

  it('leaves the entries enabled for a live result', () => {
    const entries = buildMenuEntries(details(true), { isMac: false, isRoot: false });
    expect(entries.every((e) => e.type === 'item' ? !e.disabled : e.type === 'separator')).toBe(true);
  });
});

describe('buildSnapshotRowEntries', () => {
  it('offers open, compare and a danger delete', () => {
    const entries = buildSnapshotRowEntries({ openReason: null, compareReason: null });
    expect(entries.map((e) => (e.type === 'item' ? e.action : '-'))).toEqual([
      'snapshotRowOpen', 'snapshotRowCompare', '-', 'snapshotRowDelete',
    ]);
    expect(entries.at(-1)).toMatchObject({ danger: true });
    expect(entries.every((e) => e.type !== 'item' || !e.disabled)).toBe(true);
  });

  it('says why something cannot be done now', () => {
    const [open, compare, , remove] = buildSnapshotRowEntries({ openReason: 'Busy.', compareReason: 'Rescan first.' });
    expect(open).toMatchObject({ disabled: true, title: 'Busy.' });
    expect(compare).toMatchObject({ disabled: true, title: 'Rescan first.' });
    expect(remove).toMatchObject({ disabled: false });
  });
});
