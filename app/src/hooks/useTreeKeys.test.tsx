import type { KeyboardEvent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NodeView } from '../api';
import { useDiscardPile } from '../discardPile';
import { useFileActions } from '../fileActions';
import { useAppStore } from '../store';
import { TreeModel } from '../treeModel';
import { useTreeKeys } from './useTreeKeys';

const node = (id: number, name: string, isDir = false) =>
  ({ id, name, is_dir: isDir, has_children: isDir }) as NodeView;

/** home > Music > (song), Documents, note.txt; what is behind them comes with `loadEnd`. */
function tree() {
  const model = new TreeModel(node(0, '/home/me', true));
  model.get(0)!.expanded = true;
  model.addPage(0, 0, [node(1, 'Music', true), node(2, 'Documents', true), node(3, 'note.txt')], 3);
  model.addPage(1, 0, [node(10, 'song.mp3')], 200);
  model.get(1)!.expanded = true;
  return model;
}

const add = vi.fn();
const requestTrash = vi.fn();
const openMenu = vi.fn();
const onMove = vi.fn((id: number) => useAppStore.setState({ selectedId: id }));
const onActivate = vi.fn();
const setExpanded = vi.fn();

/** What the keys do in `model`. */
function keysOf(model: TreeModel, loadEnd: (cancelled: () => boolean) => Promise<void> = async () => {}) {
  let handler: ReturnType<typeof useTreeKeys> = () => {};
  const rows = model.rows();
  const rowOf = new Map(rows.flatMap((row, i) => (row.kind === 'node' ? [[row.id, i] as const] : [])));
  function Probe() {
    handler = useTreeKeys({ tree: { model, setExpanded, loadEnd }, rows, scanId: 7, rowOf, onMove, onActivate });
    return null;
  }
  renderToStaticMarkup(<Probe />);
  let time = 0;
  /** Whether the tree took the key. */
  return (key: string, over: Partial<KeyboardEvent> = {}) => {
    const preventDefault = vi.fn();
    time += 100;
    handler({ key, timeStamp: time, preventDefault, ...over } as unknown as KeyboardEvent<HTMLDivElement>);
    return preventDefault.mock.calls.length > 0;
  };
}

const select = (selectedId: number | null) => useAppStore.setState({ selectedId });

beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({ ...useAppStore.getInitialState(), focusId: 0 });
  useDiscardPile.setState({ add });
  useFileActions.setState({ requestTrash, openMenu });
  vi.stubGlobal('document', { getElementById: () => ({ getBoundingClientRect: () => ({ left: 10, top: 40, bottom: 72 }) }) });
});

describe('deleting in the folder tree', () => {
  it('puts the selected item on the list, or asks before it is moved', () => {
    const press = keysOf(tree());
    select(2);
    expect(press('Delete')).toBe(true);
    expect(add).toHaveBeenCalledWith([2]);
    expect(requestTrash).not.toHaveBeenCalled();
    expect(press('Delete', { shiftKey: true })).toBe(true);
    expect(requestTrash).toHaveBeenCalledWith(7, 2);
  });

  it('spares the scanned folder, what is not on screen, and everything while a key is held', () => {
    const press = keysOf(tree());
    for (const id of [0, 999, null]) {
      select(id);
      press('Delete');
      press('Delete', { shiftKey: true });
    }
    select(2);
    press('Delete', { repeat: true });
    press('Delete', { shiftKey: true, repeat: true });
    expect(add).not.toHaveBeenCalled();
    expect(requestTrash).not.toHaveBeenCalled();
  });

  it('changes nothing in a snapshot', () => {
    useAppStore.setState({ resultSource: { kind: 'snapshot', created_unix_ms: 1 } });
    const press = keysOf(tree());
    select(2);
    press('Delete');
    press('Delete', { shiftKey: true });
    expect(add).not.toHaveBeenCalled();
    expect(requestTrash).not.toHaveBeenCalled();
  });
});

describe('moving in the folder tree', () => {
  it('goes from item to item, past the line that loads more', () => {
    const press = keysOf(tree());
    select(1);
    for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp']) expect(press(key)).toBe(true);
    expect(onMove.mock.calls.map(([id]) => id)).toEqual([10, 2, 3, 3, 2]);
  });

  it('opens and closes folders, and goes to the folder around an item', () => {
    const press = keysOf(tree());
    select(10);
    press('ArrowLeft');
    expect(onMove).toHaveBeenLastCalledWith(1);
    press('ArrowLeft');
    expect(setExpanded).toHaveBeenLastCalledWith(1, false);
    press('ArrowRight');
    expect(onMove).toHaveBeenLastCalledWith(10);
    select(2);
    press('ArrowRight');
    expect(setExpanded).toHaveBeenLastCalledWith(2, true);
    press('Enter');
    expect(onActivate).toHaveBeenCalledWith(2);
  });

  it('goes to the last item only after all before it are there', async () => {
    const model = tree();
    const press = keysOf(model, async () => {
      model.addPage(0, 3, [node(4, 'old.zip')], 3);
    });
    select(1);
    expect(press('End')).toBe(true);
    await vi.waitFor(() => expect(onMove).toHaveBeenCalledWith(4));
  });

  it.each([
    ['the next key', (press: (key: string) => boolean) => void press('Home'), [[0]]],
    ['a click on another item', () => select(2), []],
  ])('gives up the way to the end for %s', async (_, instead, moves) => {
    let ask = () => false;
    let arrive = () => {};
    const press = keysOf(tree(), (cancelled) => {
      ask = cancelled;
      return new Promise((done) => {
        arrive = done;
      });
    });
    select(1);
    press('End');
    expect(ask()).toBe(false);
    instead(press);
    expect(ask()).toBe(true);
    arrive();
    await Promise.resolve();
    await Promise.resolve();
    expect(onMove.mock.calls).toEqual(moves);
  });

  it('finds an item by its name', () => {
    const press = keysOf(tree());
    select(0);
    for (const key of ['d', 'o']) expect(press(key)).toBe(true);
    expect(onMove.mock.calls).toEqual([[2], [2]]);
    // An arrow ends what was typed.
    press('ArrowDown');
    press('m');
    expect(onMove).toHaveBeenLastCalledWith(1);
  });

  it('leaves the other keys to the window', () => {
    const press = keysOf(tree());
    select(1);
    for (const key of ['Tab', 'Escape', 'Backspace', 'F5', ' ']) expect(press(key)).toBe(false);
    for (const held of ['ctrlKey', 'altKey', 'metaKey'] as const) expect(press('ArrowUp', { [held]: true })).toBe(false);
    expect(press('f', { ctrlKey: true })).toBe(false);
    expect(onMove).not.toHaveBeenCalled();
  });

  it('goes on in the open folder when nothing is selected', () => {
    useAppStore.setState({ focusId: 2 });
    // The folder is not selected yet, so it is no target itself.
    const press = keysOf(tree());
    select(999);
    press('Enter');
    expect(onMove).toHaveBeenCalledWith(2);
    expect(onActivate).not.toHaveBeenCalled();
  });
});

it('asks for the menu below the row', () => {
  const press = keysOf(tree());
  select(2);
  expect(press('F10', { shiftKey: true })).toBe(true);
  expect(openMenu).toHaveBeenCalledWith(7, 2, 42, 72, 40);
});
