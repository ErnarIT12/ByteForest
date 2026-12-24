import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), getChildren: vi.fn() }));

import { getChildren, type NodeView } from './api';
import { createFolderTree, type FolderTree } from './folderTree';
import { useAppStore } from './store';

const SCAN = 7;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const app = useAppStore;

/** What the back end has: the folders with what is in them, by id. */
let disk: Record<number, number[]>;
const node = (id: number, size = 1): NodeView => ({
  id, name: `n${id}`, size, alloc: size, files: 1, dirs: 0, is_dir: id in disk, has_children: id in disk, mtime: 0,
  percent_of_parent: 0,
});

/** Reading `folder` waits until the returned function is called. */
function holdUp(folder: number): () => void {
  let go = () => {};
  const gate = new Promise<void>((resolve) => { go = resolve; });
  const answer = vi.mocked(getChildren).getMockImplementation()!;
  vi.mocked(getChildren).mockImplementation(async (id, ...rest) => {
    const nodes = await answer(id, ...rest);
    if (id === folder) await gate;
    return nodes;
  });
  return go;
}

let tree: FolderTree;
let stop: () => void;
const start = async () => {
  tree = createFolderTree(node(0), SCAN);
  stop = tree.follow();
  await settle();
};
const ids = () => tree.shown.getState().rows.map((row) => (row.kind === 'node' ? row.id : `more in ${row.parent}`));
const target = () => tree.shown.getState().target;
const reads = () => vi.mocked(getChildren).mock.calls.map(([id]) => id);
const reveal = (path: number[]) => app.setState((s) => ({ reveal: { path, seq: (s.reveal?.seq ?? 0) + 1 } }));
/** `id` is moved from the folder `parent`. */
const remove = (id: number, parent: number, all = false) => {
  disk = { ...disk, [parent]: disk[parent].filter((child) => child !== id) };
  app.setState((s) => ({
    root: node(0, 99), invalidation: { seq: (s.invalidation?.seq ?? 0) + 1, nodeId: id, parentId: parent, all },
  }));
};

beforeEach(() => {
  // 0 > 1 > (10, 11 > 110), 2 > (20, 21), 3 > (30, 31)
  disk = { 0: [1, 2, 3], 1: [10, 11], 11: [110], 2: [20, 21], 3: [30, 31] };
  vi.mocked(getChildren).mockReset().mockImplementation(async (id, _sort, offset, limit) =>
    disk[id].slice(offset, offset + limit).map((child) => node(child)));
  app.getState().reset();
  app.setState({ root: node(0), rootId: 0, resultScanId: SCAN });
});
afterEach(() => stop());

describe('the folder tree of a result', () => {
  it('starts with what is in the scanned folder and shows what was asked for before', async () => {
    reveal([0, 2, 21]);
    await start();
    expect(getChildren).toHaveBeenCalledWith(0, 'SizeDesc', 0, 200, SCAN);
    expect(ids()).toEqual([0, 1, 2, 20, 21, 3]);
    expect(target()).toBe(21);
  });

  it('opens the way to an item, and drops that wish for a later one', async () => {
    await start();
    const go = holdUp(2);
    reveal([0, 2, 20]);
    reveal([0, 1, 11]);
    await settle();
    expect(target()).toBe(11);
    go();
    await settle();
    expect(target()).toBe(11);
    tree.reached();
    expect(target()).toBeNull();
    // The same item again.
    tree.bringIntoView(11);
    expect(target()).toBe(11);
  });

  it('follows the keyboard rather than an item that still loads', async () => {
    await start();
    const go = holdUp(2);
    reveal([0, 2, 20]);
    tree.bringIntoView(3);
    go();
    await settle();
    expect(target()).toBe(3);
  });

  it('keeps what is open and how far it is scrolled as long as the result is there', async () => {
    await start();
    tree.setExpanded(1, true);
    await settle();
    tree.noteRowsAbove(2.5);
    app.setState({ resultView: 'files' });
    app.setState({ resultView: 'settings' });
    app.setState({ resultView: 'map' });
    await settle();
    expect(ids()).toEqual([0, 1, 10, 11, 2, 3]);
    expect(tree.rowsAbove()).toBe(2.5);
  });

  it('listens no more once another result is there', async () => {
    await start();
    vi.mocked(getChildren).mockClear();
    app.setState({ resultScanId: SCAN + 1, baselineSeq: 1, reveal: { path: [0, 1, 10], seq: 1 } });
    stop();
    app.setState({ resultScanId: SCAN, baselineSeq: 2 });
    await settle();
    expect(getChildren).not.toHaveBeenCalled();
  });
});

describe('the folder tree after items have gone', () => {
  beforeEach(async () => {
    await start();
    for (const id of [1, 11, 2]) {
      tree.setExpanded(id, true);
      await settle();
    }
    expect(ids()).toEqual([0, 1, 10, 11, 110, 2, 20, 21, 3]);
    vi.mocked(getChildren).mockClear();
  });

  it('reads the folders on the way to one item again and leaves the rest as it is', async () => {
    remove(10, 1);
    await settle();
    expect(ids()).toEqual([0, 1, 11, 110, 2, 20, 21, 3]);
    expect(reads().sort()).toEqual([0, 1]);
    expect(tree.model.get(0)!.node.size).toBe(99);
    vi.mocked(getChildren).mockClear();
    remove(20, 2);
    await settle();
    expect(ids()).toEqual([0, 1, 11, 110, 2, 21, 3]);
    expect(reads().sort()).toEqual([0, 2]);
  });

  it('does not believe a page that was read before the item went', async () => {
    const go = holdUp(3);
    tree.setExpanded(3, true);
    remove(30, 3);
    go();
    await settle();
    expect(ids()).toEqual([0, 1, 10, 11, 110, 2, 20, 21, 3, 31]);
  });

  it('leaves no row behind when two items go shortly after each other', async () => {
    const go = holdUp(1);
    remove(10, 1);
    remove(20, 2);
    go();
    await settle();
    expect(ids()).toEqual([0, 1, 11, 110, 2, 21, 3]);
  });

  it('reads every open folder again after many items, or one from a folder that was never opened', async () => {
    remove(20, 2, true);
    await settle();
    expect(ids()).toEqual([0, 1, 10, 11, 110, 2, 21, 3]);
    expect(reads().sort()).toEqual([0, 1, 11, 2]);
    vi.mocked(getChildren).mockClear();
    // From 31 in folder 3, which has not been opened.
    app.setState((s) => ({ invalidation: { seq: s.invalidation!.seq + 1, nodeId: 40, parentId: 31 } }));
    await settle();
    expect(ids()).toEqual([0, 1, 10, 11, 110, 2, 21, 3]);
    expect(reads().sort()).toEqual([0, 1, 11, 2]);
  });

  it('starts again with the scanned folder when a folder cannot be read', async () => {
    vi.mocked(getChildren).mockRejectedValueOnce('no');
    remove(10, 1);
    await settle();
    expect(ids()).toEqual([0, 1, 2, 3]);
  });
});

describe('the folder tree while comparing', () => {
  it('fetches every loaded row again, in its place', async () => {
    await start();
    tree.setExpanded(1, true);
    await settle();
    vi.mocked(getChildren).mockClear().mockImplementation(async (id) => disk[id].map((child) => node(child, 5)));
    app.setState({ baselineSeq: 1 });
    await settle();
    expect(ids()).toEqual([0, 1, 10, 11, 2, 3]);
    expect(reads().sort()).toEqual([0, 1]);
    expect(tree.model.get(10)!.node.size).toBe(5);
  });
});
