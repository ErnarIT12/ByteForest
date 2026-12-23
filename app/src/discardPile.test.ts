import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BatchTrashResult, DiscardSummary, NodeView, ScanDone } from './api';

const api = vi.hoisted(() => ({
  discardSummary: vi.fn(),
  nodeDetails: vi.fn(),
  moveNodeToTrash: vi.fn(),
  moveNodesToTrash: vi.fn(),
  locateNode: vi.fn(),
}));
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), ...api }));

import { resetSettingsStore } from './hooks/useSettings';
import { useFileActions } from './fileActions';
import { useDiscardPile } from './discardPile';
import { useAppStore } from './store';

const root: NodeView = {
  id: 0,
  name: 'C:',
  size: 1000,
  alloc: 1000,
  files: 10,
  dirs: 3,
  is_dir: true,
  has_children: true,
  mtime: 0,
  percent_of_parent: 0,
};
const done: ScanDone = {
  scan_id: 1,
  root,
  stats: {
    files: 10,
    dirs: 3,
    bytes: 1000,
    elapsed_ms: 1,
    method: 'Walk',
    fallback_reason: null,
    skipped_records: 0,
    errors: 0,
  },
};

const summaryOf = (...ids: number[]): DiscardSummary => ({
  items: ids.map((id) => ({ id, name: `n${id}`, path: `C:\\n${id}`, size: 100, is_dir: false })),
  count: ids.length,
  bytes: ids.length * 100,
  refused: [],
});

/** Lets pending promise callbacks run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  vi.resetAllMocks();
  resetSettingsStore();
  useFileActions.setState({ confirm: null, menu: null });
  useAppStore.getState().reset();
  const app = useAppStore.getState();
  app.beginScan('C');
  app.scanResolved(1);
  useAppStore.getState().handleDone(done);
  useDiscardPile.getState().bindScan(null);
  useDiscardPile.getState().bindScan(1);
  api.discardSummary.mockImplementation((_scan: number, nodes: number[]) =>
    Promise.resolve(summaryOf(...nodes)),
  );
  api.locateNode.mockResolvedValue([]);
});

describe('snapshot view', () => {
  it('refuses to queue anything while the shown result is a snapshot', async () => {
    useAppStore.setState({ resultSource: { kind: 'snapshot', created_unix_ms: 5 } });
    useDiscardPile.getState().add([4, 5]);
    await settle();
    expect(useDiscardPile.getState().ids).toEqual([]);
    useAppStore.setState({ resultSource: { kind: 'live' } });
    useDiscardPile.getState().add([4]);
    expect(useDiscardPile.getState().ids).toEqual([4]);
  });
});

describe('Discard Pile queue', () => {
  it('queues each id once and never the root', async () => {
    useDiscardPile.getState().add([4, 5, 4, 0]);
    await settle();
    const pile = useDiscardPile.getState();
    expect(pile.ids).toEqual([4, 5]);
    expect(pile.has(4)).toBe(true);
    expect(pile.has(0)).toBe(false);
    expect(pile.summary?.count).toBe(2);
  });

  it('removes and clears items', async () => {
    useDiscardPile.getState().add([4, 5, 6]);
    useDiscardPile.getState().remove(5);
    expect(useDiscardPile.getState().ids).toEqual([4, 6]);
    useDiscardPile.getState().clear();
    await settle();
    expect(useDiscardPile.getState().ids).toEqual([]);
    expect(useDiscardPile.getState().summary).toBeNull();
  });

  it('prunes ids the backend no longer lists, such as nested items', async () => {
    api.discardSummary.mockResolvedValue(summaryOf(4));
    useDiscardPile.getState().add([4, 5]);
    await settle();
    expect(useDiscardPile.getState().ids).toEqual([4]);
    expect(useDiscardPile.getState().idSet.has(5)).toBe(false);
  });

  it('drops a protected place and says which one it was', async () => {
    api.discardSummary.mockResolvedValue({
      ...summaryOf(2),
      refused: [{ id: 1, name: 'Windows', protection: 'system' }],
    });
    useDiscardPile.getState().add([1, 2]);
    await settle();
    expect(useDiscardPile.getState().ids).toEqual([2]);
    expect(useDiscardPile.getState().refusal).toEqual({ name: 'Windows', protection: 'system' });
  });

  it('starts empty for another scan result', () => {
    useDiscardPile.getState().add([4]);
    useDiscardPile.getState().bindScan(2);
    expect(useDiscardPile.getState().ids).toEqual([]);
    expect(useDiscardPile.getState().scanId).toBe(2);
  });

  it('ignores adds while no result is bound', () => {
    useDiscardPile.getState().bindScan(null);
    useDiscardPile.getState().add([4]);
    expect(useDiscardPile.getState().ids).toEqual([]);
  });

  it('updates additions and removals in a single batch refresh', async () => {
    useDiscardPile.getState().add([4, 5]);
    await settle();
    api.discardSummary.mockClear();
    useDiscardPile.getState().updateBatch([6, 7], [4]);
    await settle();
    expect(useDiscardPile.getState().ids).toEqual([5, 6, 7]);
    expect(api.discardSummary).toHaveBeenCalledTimes(1);
  });
});

describe('Discard Pile batch move', () => {
  const result: BatchTrashResult = {
    moved: [
      { id: 4, bytes: 100, files: 1, dirs: 0, parent: 0 },
      { id: 5, bytes: 200, files: 2, dirs: 0, parent: 0 },
    ],
    failed: [{ id: 6, name: 'n6', error: 'in use' }],
    bytes: 300,
    files: 3,
    dirs: 0,
  };

  it('removes moved items, keeps failed ones queued and updates the totals once', async () => {
    useDiscardPile.getState().add([4, 5, 6]);
    await settle();
    // After the batch the backend only knows the item that failed.
    api.moveNodesToTrash.mockImplementation(() => {
      api.discardSummary.mockResolvedValue(summaryOf(6));
      return Promise.resolve(result);
    });
    const before = useAppStore.getState().generation;
    useDiscardPile.getState().requestMoveAll();
    expect(useDiscardPile.getState().confirming).toBe(true);
    await useDiscardPile.getState().confirmMoveAll();
    await settle();

    expect(api.moveNodesToTrash).toHaveBeenCalledWith(1, [4, 5, 6]);
    const pile = useDiscardPile.getState();
    expect(pile.ids).toEqual([6]);
    expect(pile.busy).toBe(false);
    expect(pile.confirming).toBe(false);
    expect(pile.outcome).toMatchObject({ moved: 2, bytes: 300, error: null });
    expect(pile.outcome?.failed.map((f) => f.id)).toEqual([6]);
    const app = useAppStore.getState();
    expect(app.root).toMatchObject({ size: 700, files: 7 });
    expect(app.generation).toBe(before + 1);
  });

  it('reports a failed batch and keeps every item queued', async () => {
    useDiscardPile.getState().add([4]);
    await settle();
    api.moveNodesToTrash.mockRejectedValue('A scan is in progress or the results have changed.');
    useDiscardPile.getState().requestMoveAll();
    await useDiscardPile.getState().confirmMoveAll();
    const pile = useDiscardPile.getState();
    expect(pile.ids).toEqual([4]);
    expect(pile.outcome?.error).toContain('scan is in progress');
    expect(pile.busy).toBe(false);
  });

  it('does not ask to move an empty pile', () => {
    useDiscardPile.getState().requestMoveAll();
    expect(useDiscardPile.getState().confirming).toBe(false);
  });
});

describe('trash confirmations', () => {
  it('moves a batch immediately when confirmations are disabled', async () => {
    resetSettingsStore({ confirm_before_trash: false });
    api.moveNodesToTrash.mockResolvedValue({ moved: [], failed: [], bytes: 0, files: 0, dirs: 0 });
    useDiscardPile.getState().add([4, 5]);
    await settle();
    useDiscardPile.getState().requestMoveAll();
    await settle();
    expect(useDiscardPile.getState().confirming).toBe(false);
    expect(api.moveNodesToTrash).toHaveBeenCalledWith(1, [4, 5]);
  });

  it('ignores a second request while the first one is still running', async () => {
    resetSettingsStore({ confirm_before_trash: false });
    api.nodeDetails.mockImplementation((_scan: number, id: number) =>
      Promise.resolve({ node: { ...root, id }, path: 'C:\\demo' }));
    let finish: (result: unknown) => void = () => {};
    api.moveNodeToTrash.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const first = useFileActions.getState().requestTrash(1, 4);
    await settle();
    await useFileActions.getState().requestTrash(1, 5);
    expect(api.moveNodeToTrash).toHaveBeenCalledTimes(1);
    finish({ bytes: 1, files: 1, dirs: 0, parent: 0, next: null });
    await first;
    // Free again once the first move is over.
    void useFileActions.getState().requestTrash(1, 5);
    await settle();
    expect(api.moveNodeToTrash).toHaveBeenCalledTimes(2);
    finish({ bytes: 1, files: 1, dirs: 0, parent: 0, next: null });
    await settle();
  });

  for (const confirm of [true, false]) {
    for (const source of ['menu', 'shortcut']) {
      it(`${source} respects confirm_before_trash=${confirm}`, async () => {
        resetSettingsStore({ confirm_before_trash: confirm });
        const details = { node: { ...root, id: 4 }, path: 'C:\\demo' };
        api.nodeDetails.mockResolvedValue(details);
        api.moveNodeToTrash.mockRejectedValue('test item');
        const actions = useFileActions.getState();
        if (source === 'menu') {
          await actions.openMenu(1, 4, 0, 0);
          actions.runMenuAction('trash');
        } else {
          await actions.requestTrash(1, 4);
        }
        expect(Boolean(useFileActions.getState().confirm)).toBe(confirm);
        expect(api.moveNodeToTrash).toHaveBeenCalledTimes(confirm ? 0 : 1);
      });
    }
  }
});
