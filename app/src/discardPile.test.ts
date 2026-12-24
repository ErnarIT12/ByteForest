import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_DISCARD_IDS, type BatchTrashResult, type DiscardSummary, type NodeView, type ScanDone,
} from './api';

const api = vi.hoisted(() => ({
  discardSummary: vi.fn(),
  nodeDetails: vi.fn(),
  moveNodeToTrash: vi.fn(),
  moveNodesToTrash: vi.fn(),
  cancelTrash: vi.fn(),
  onTrashProgress: vi.fn(),
  locateNode: vi.fn(),
  findNodes: vi.fn(),
  listDrives: vi.fn(),
}));
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), ...api }));

import { resetSettingsStore } from './hooks/useSettings';
import { useFileActions } from './fileActions';
import { forgetQueues } from './discardMemory';
import { setQueued, useDiscardPile } from './discardPile';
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
  finished_unix_ms: 1_700_000_000_000,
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
  items: ids.map((id) => ({
    id, name: `n${id}`, path: `C:\\n${id}`, size: 100, is_dir: false, verified_copy: false,
    incomplete: false, in_cloud: false,
  })),
  count: ids.length,
  alloc: 0,
  bytes: ids.length * 100,
  refused: [],
  last_copies: [],
  last_copies_total: 0,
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
  useDiscardPile.getState().bindScan(null, null);
  forgetQueues();
  useDiscardPile.getState().bindScan(1, 'C:');
  api.listDrives.mockResolvedValue([]);
  api.discardSummary.mockImplementation((_scan: number, nodes: number[]) =>
    Promise.resolve(summaryOf(...nodes)),
  );
  api.locateNode.mockResolvedValue([]);
  api.onTrashProgress.mockResolvedValue(() => {});
  api.cancelTrash.mockResolvedValue(undefined);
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

  it('can be filled while a scan runs, but moves nothing', async () => {
    useAppStore.getState().beginScan('C');
    useDiscardPile.getState().add([4, 5]);
    await settle();
    await useDiscardPile.getState().requestMoveAll();
    expect(useDiscardPile.getState()).toMatchObject({ ids: [4, 5], confirming: null });
    expect(api.moveNodesToTrash).not.toHaveBeenCalled();
    // Cancelled: the shown result is what it was, and so is the queue.
    useAppStore.getState().scanResolved(2);
    useAppStore.getState().handleError({ scan_id: 2, cause: 'cancelled', message: 'cancelled' });
    await useDiscardPile.getState().requestMoveAll();
    expect(useDiscardPile.getState().confirming?.count).toBe(2);
  });

  it('ignores adds while no result is bound', () => {
    useDiscardPile.getState().bindScan(null, null);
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

describe('setQueued', () => {
  it('adds or takes out all of the items at once', async () => {
    api.discardSummary.mockResolvedValueOnce(summaryOf(4, 5, 6)).mockResolvedValueOnce(summaryOf(5));
    setQueued([4, 5, 6], true);
    await settle();
    expect(useDiscardPile.getState().ids).toEqual([4, 5, 6]);
    setQueued([4, 6], false);
    await settle();
    expect(useDiscardPile.getState().ids).toEqual([5]);
    expect(api.discardSummary).toHaveBeenCalledTimes(2);
  });
});

describe('Discard Pile batch move', () => {
  const result: BatchTrashResult = {
    moved: [
      { id: 4, bytes: 100, files: 1, dirs: 0, parent: 0 },
      { id: 5, bytes: 200, files: 2, dirs: 0, parent: 0 },
    ],
    failed: [{ id: 6, name: 'n6', error: 'in use' }],
    stopped: false,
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
    await useDiscardPile.getState().requestMoveAll();
    expect(useDiscardPile.getState().confirming?.count).toBe(3);
    await useDiscardPile.getState().confirmMoveAll();
    await settle();

    expect(api.moveNodesToTrash).toHaveBeenCalledWith(1, [4, 5, 6]);
    const pile = useDiscardPile.getState();
    expect(pile.ids).toEqual([6]);
    expect(pile.busy).toBe(false);
    expect(pile.confirming).toBeNull();
    expect(pile.outcome).toMatchObject({ moved: 2, bytes: 300, stopped: false, error: null });
    expect(pile.outcome?.failed.map((f) => f.id)).toEqual([6]);
    const app = useAppStore.getState();
    expect(app.root).toMatchObject({ size: 700, files: 7 });
    expect(app.generation).toBe(before + 1);
    expect(api.listDrives).toHaveBeenCalledTimes(1);
  });

  it('reports a failed batch and keeps every item queued', async () => {
    useDiscardPile.getState().add([4]);
    await settle();
    api.moveNodesToTrash.mockRejectedValue('A scan is in progress or the results have changed.');
    await useDiscardPile.getState().requestMoveAll();
    await useDiscardPile.getState().confirmMoveAll();
    const pile = useDiscardPile.getState();
    expect(pile.ids).toEqual([4]);
    expect(pile.outcome?.error).toContain('scan is in progress');
    expect(pile.busy).toBe(false);
  });

  it('does not ask to move an empty pile', async () => {
    await useDiscardPile.getState().requestMoveAll();
    expect(useDiscardPile.getState().confirming).toBeNull();
  });

  for (const confirm of [true, false]) {
    it(`never moves an item taken out right before (confirm_before_trash=${confirm})`, async () => {
      resetSettingsStore({ confirm_before_trash: confirm });
      api.moveNodesToTrash.mockResolvedValue({ ...result, moved: [], failed: [] });
      useDiscardPile.getState().add([4, 5]);
      await settle();
      // The backend has not answered for the shorter queue yet.
      useDiscardPile.getState().remove(5);
      expect(useDiscardPile.getState().summary?.count).toBe(2);
      await useDiscardPile.getState().requestMoveAll();
      await useDiscardPile.getState().confirmMoveAll();
      expect(api.moveNodesToTrash.mock.calls).toEqual([[1, [4]]]);
    });
  }

  it('asks when no copy of a file would stay, even with confirmations turned off', async () => {
    resetSettingsStore({ confirm_before_trash: false });
    api.discardSummary.mockResolvedValue({
      ...summaryOf(4, 5),
      last_copies: [{ id: 5, name: 'photo.jpg', copies: 2 }],
      last_copies_total: 1,
    });
    useDiscardPile.getState().add([4, 5]);
    await useDiscardPile.getState().requestMoveAll();
    expect(api.moveNodesToTrash).not.toHaveBeenCalled();
    expect(useDiscardPile.getState().confirming?.last_copies_total).toBe(1);
    expect([...useDiscardPile.getState().lastCopyIds]).toEqual([5]);
    useDiscardPile.getState().clear();
    expect(useDiscardPile.getState().lastCopyIds.size).toBe(0);
  });

  it.each(['incomplete', 'in_cloud'] as const)(
    'asks when an item is %s, even with confirmations turned off',
    async (mark) => {
      resetSettingsStore({ confirm_before_trash: false });
      const described = summaryOf(4, 5);
      described.items[1][mark] = true;
      api.discardSummary.mockResolvedValue(described);
      useDiscardPile.getState().add([4, 5]);
      await useDiscardPile.getState().requestMoveAll();
      expect(api.moveNodesToTrash).not.toHaveBeenCalled();
      expect(useDiscardPile.getState().confirming).toEqual(described);
    },
  );

  it('asks about what ByteForest suggested, even with confirmations turned off', async () => {
    resetSettingsStore({ confirm_before_trash: false });
    api.moveNodesToTrash.mockResolvedValue({ ...result, moved: [], failed: [] });
    useDiscardPile.getState().add([4]);
    useDiscardPile.getState().addSuggested([5, 6]);
    expect(useDiscardPile.getState().ids).toEqual([4, 5, 6]);
    await useDiscardPile.getState().requestMoveAll();
    expect(useDiscardPile.getState().confirming?.count).toBe(3);
    useDiscardPile.getState().cancelMoveAll();
    // A list that was emptied starts anew.
    useDiscardPile.getState().updateBatch([], [4, 5, 6]);
    useDiscardPile.getState().add([7]);
    await useDiscardPile.getState().requestMoveAll();
    expect(api.moveNodesToTrash.mock.calls).toEqual([[1, [7]]]);
  });

  it('knows which folders are selected, so that their content counts as selected too', async () => {
    const described = summaryOf(4, 5);
    described.items[1].is_dir = true;
    api.discardSummary.mockResolvedValue(described);
    useDiscardPile.getState().add([4, 5]);
    await settle();
    expect([...useDiscardPile.getState().folders]).toEqual(['C:\\n5']);
    useDiscardPile.getState().clear();
    expect(useDiscardPile.getState().folders.size).toBe(0);
  });

  it('says how many items did not fit', async () => {
    const all = Array.from({ length: MAX_DISCARD_IDS + 2 }, (_, i) => i + 1);
    useDiscardPile.getState().add(all.slice(0, MAX_DISCARD_IDS - 1));
    expect(useDiscardPile.getState().overflow).toBeNull();
    useDiscardPile.getState().add(all);
    expect(useDiscardPile.getState().ids).toHaveLength(MAX_DISCARD_IDS);
    expect(useDiscardPile.getState().overflow).toEqual({ left: 2 });
    useDiscardPile.getState().updateBatch([MAX_DISCARD_IDS + 1], [1]);
    expect(useDiscardPile.getState().overflow).toBeNull();
    // The root never counts: it cannot be selected at all.
    useDiscardPile.getState().add([0, MAX_DISCARD_IDS + 2]);
    expect(useDiscardPile.getState().overflow).toEqual({ left: 1 });
  });

  it('closes the confirmation when the queue changes behind it', async () => {
    useDiscardPile.getState().add([4, 5]);
    await useDiscardPile.getState().requestMoveAll();
    expect(useDiscardPile.getState().confirming?.count).toBe(2);
    useDiscardPile.getState().remove(5);
    expect(useDiscardPile.getState().confirming).toBeNull();
    await useDiscardPile.getState().confirmMoveAll();
    expect(api.moveNodesToTrash).not.toHaveBeenCalled();
  });

  it('answers an outdated description with the newest one', async () => {
    const answers: ((summary: DiscardSummary) => void)[] = [];
    api.discardSummary.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    useDiscardPile.getState().add([4]);
    const first = useDiscardPile.getState().refresh();
    useDiscardPile.getState().add([5]);
    answers[2](summaryOf(4, 5));
    answers[1](summaryOf(4));
    expect((await first)?.count).toBe(2);
    expect(useDiscardPile.getState().summary?.count).toBe(2);
  });

  it('shows how far a batch is and stops it, keeping the rest queued', async () => {
    let report: (e: { scan_id: number; done: number; total: number }) => void = () => {};
    const unlisten = vi.fn();
    api.onTrashProgress.mockImplementation((cb: typeof report) => {
      report = cb;
      return Promise.resolve(unlisten);
    });
    let finish: (value: BatchTrashResult) => void = () => {};
    api.moveNodesToTrash.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    useDiscardPile.getState().add([4, 5, 6]);
    await useDiscardPile.getState().requestMoveAll();
    const running = useDiscardPile.getState().confirmMoveAll();
    await settle();
    expect(useDiscardPile.getState()).toMatchObject({ busy: true, confirming: null });
    expect(useDiscardPile.getState().progress).toEqual({ done: 0, total: 3 });
    report({ scan_id: 1, done: 1, total: 3 });
    report({ scan_id: 9, done: 7, total: 8 });
    expect(useDiscardPile.getState().progress).toEqual({ done: 1, total: 3 });

    useDiscardPile.getState().stopMoveAll();
    useDiscardPile.getState().stopMoveAll();
    expect(api.cancelTrash).toHaveBeenCalledTimes(1);
    expect(useDiscardPile.getState().stopping).toBe(true);
    finish({ ...result, moved: result.moved.slice(0, 1), failed: [], stopped: true, bytes: 100 });
    await running;
    const pile = useDiscardPile.getState();
    expect(pile).toMatchObject({ busy: false, stopping: false, progress: null, ids: [5, 6] });
    expect(pile.outcome).toMatchObject({ moved: 1, stopped: true, error: null });
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it('says so when it cannot change because it is being moved', () => {
    useDiscardPile.getState().add([4, 5]);
    useDiscardPile.setState({ busy: true, refusal: null });
    const refused = [() => useDiscardPile.getState().add([6]), () => useDiscardPile.getState().remove(4)].map((change) => {
      change();
      return useDiscardPile.getState().refusal;
    });
    useDiscardPile.setState({ busy: false });
    expect(refused).toEqual([{ moving: true }, { moving: true }]);
    // Each attempt counts, also when the word about the one before is still to be read.
    expect(refused[0]).not.toBe(refused[1]);
    expect(useDiscardPile.getState().ids).toEqual([4, 5]);
  });

  it('leaves the selection as it is at the end, unless that went along', async () => {
    let finish: (value: BatchTrashResult) => void = () => {};
    api.moveNodesToTrash.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    // Whatever was in 7 has gone with it.
    api.locateNode.mockImplementation(async (_scan: number, id: number) => {
      if (id >= 70) throw new Error('unknown node');
      return [];
    });
    const selectedAfter = async (before: number, during: number | null) => {
      useAppStore.getState().select(before);
      useDiscardPile.getState().add([7]);
      await useDiscardPile.getState().requestMoveAll();
      const running = useDiscardPile.getState().confirmMoveAll();
      await settle();
      useAppStore.getState().select(during);
      finish({ moved: [{ id: 7, parent: 0, bytes: 1, files: 1, dirs: 0 }], failed: [], stopped: false, bytes: 1, files: 1, dirs: 0 });
      await running;
      return useAppStore.getState().selectedId;
    };
    expect(await selectedAfter(5, 5)).toBe(5);
    expect(await selectedAfter(5, 6)).toBe(6);
    expect(await selectedAfter(7, 6)).toBe(6);
    expect(await selectedAfter(5, null)).toBeNull();
    expect(await selectedAfter(7, 7)).toBeNull();
    expect(await selectedAfter(5, 71)).toBeNull();
  });

  it('moves nothing when it is stopped before the batch has started', async () => {
    let listen: (unlisten: () => void) => void = () => {};
    api.onTrashProgress.mockImplementation(() => new Promise((resolve) => { listen = resolve; }));
    useDiscardPile.getState().add([4]);
    await useDiscardPile.getState().requestMoveAll();
    const running = useDiscardPile.getState().confirmMoveAll();
    useDiscardPile.getState().stopMoveAll();
    listen(() => {});
    await running;
    expect(api.moveNodesToTrash).not.toHaveBeenCalled();
    expect(useDiscardPile.getState().outcome).toMatchObject({ moved: 0, stopped: true });
    expect(useDiscardPile.getState().ids).toEqual([4]);
  });

  it('still reports a batch that a new scan has interrupted', async () => {
    let finish: (value: BatchTrashResult) => void = () => {};
    api.moveNodesToTrash.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    useDiscardPile.getState().add([4, 5]);
    await useDiscardPile.getState().requestMoveAll();
    const running = useDiscardPile.getState().confirmMoveAll();
    await settle();
    useDiscardPile.getState().bindScan(2, 'D:');
    expect(useDiscardPile.getState().busy).toBe(true);
    finish({ ...result, stopped: true });
    await running;
    expect(useDiscardPile.getState()).toMatchObject({ busy: false, ids: [] });
    expect(useDiscardPile.getState().outcome).toMatchObject({ moved: 2, stopped: true });
  });
});

describe('the queue and a new scan', () => {
  const pile = () => useDiscardPile.getState();
  /** The nodes of the entries whose path is known to the new scan. */
  const knows = (nodes: Record<string, number>) =>
    api.findNodes.mockImplementation((_scan: number, entries: { path: string }[]) =>
      Promise.resolve(entries.map((entry) => nodes[entry.path] ?? null)));

  it('comes back by path when the same location is scanned again', async () => {
    pile().add([4, 5]);
    await settle();
    knows({ 'C:\\n4': 14, 'C:\\n5': 11 });
    pile().bindScan(2, 'C:');
    expect(pile()).toMatchObject({ scanId: 2, ids: [] });
    await settle();
    expect(api.findNodes).toHaveBeenCalledExactlyOnceWith(2, [
      { path: 'C:\\n4', is_dir: false },
      { path: 'C:\\n5', is_dir: false },
    ]);
    expect(pile()).toMatchObject({ ids: [14, 11], left: null });
    expect(pile().summary?.count).toBe(2);
  });

  it('still knows that something in it was suggested', async () => {
    resetSettingsStore({ confirm_before_trash: false });
    pile().addSuggested([4]);
    await settle();
    knows({ 'C:\\n4': 14 });
    pile().bindScan(2, 'C:');
    await settle();
    await pile().requestMoveAll();
    expect(pile().confirming?.count).toBe(1);
  });

  it('comes back even if the last item of the interrupted batch is still on its way', async () => {
    let finish: (value: BatchTrashResult) => void = () => {};
    api.moveNodesToTrash.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    pile().add([4, 5]);
    await pile().requestMoveAll();
    const running = pile().confirmMoveAll();
    await settle();
    knows({ 'C:\\n5': 15 });
    pile().bindScan(2, 'C:');
    await settle();
    expect(pile()).toMatchObject({ busy: true, ids: [15] });
    finish({ moved: [], failed: [], stopped: true, bytes: 0, files: 0, dirs: 0 });
    await running;
    expect(pile()).toMatchObject({ busy: false, ids: [15] });
  });

  it('says how many items are not in the new scan', async () => {
    pile().add([4, 5, 6]);
    await settle();
    knows({ 'C:\\n5': 9 });
    pile().bindScan(2, 'C:');
    await settle();
    expect(pile()).toMatchObject({ ids: [9], left: { missing: 2, copies: 0 } });
    pile().clear();
    expect(pile().left).toBeNull();
  });

  it('drops duplicates, because their comparison belongs to the old scan', async () => {
    const compared = summaryOf(4, 5);
    compared.items[1].verified_copy = true;
    api.discardSummary.mockResolvedValue(compared);
    pile().add([4, 5]);
    await settle();
    knows({ 'C:\\n4': 4, 'C:\\n5': 5 });
    api.discardSummary.mockResolvedValue(summaryOf(4));
    pile().bindScan(2, 'C:');
    await settle();
    expect(pile()).toMatchObject({ ids: [4], left: { missing: 0, copies: 1 } });
  });

  it('waits while another location or a snapshot is shown', async () => {
    pile().add([4]);
    await settle();
    knows({ 'C:\\n4': 24, 'D:\\n4': 99 });
    pile().bindScan(2, 'D:');
    await settle();
    expect(pile().ids).toEqual([]);
    expect(api.findNodes).not.toHaveBeenCalled();
    pile().bindScan(3, null);
    await settle();
    expect(pile().ids).toEqual([]);
    pile().bindScan(4, 'C:');
    await settle();
    expect(pile().ids).toEqual([24]);
  });

  it('keeps what was added before the old items were found', async () => {
    pile().add([4]);
    await settle();
    let answer: (nodes: (number | null)[]) => void = () => {};
    api.findNodes.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    pile().bindScan(2, 'C:');
    pile().add([7]);
    answer([14]);
    await settle();
    expect(pile().ids).toEqual([7, 14]);
  });

  it('never fills the queue of a result that is no longer shown', async () => {
    pile().add([4]);
    await settle();
    let answer: (nodes: (number | null)[]) => void = () => {};
    api.findNodes.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    pile().bindScan(2, 'C:');
    pile().bindScan(3, 'D:');
    answer([14]);
    await settle();
    expect(pile()).toMatchObject({ scanId: 3, ids: [], left: null });
  });

  it('stays empty once it was cleared or moved', async () => {
    pile().add([4]);
    await settle();
    pile().clear();
    pile().bindScan(2, 'C:');
    await settle();
    expect(pile().ids).toEqual([]);
    expect(api.findNodes).not.toHaveBeenCalled();
  });

  it('says so when the old items cannot be looked up', async () => {
    pile().add([4]);
    await settle();
    api.findNodes.mockRejectedValue('the results have changed');
    pile().bindScan(2, 'C:');
    await settle();
    expect(pile()).toMatchObject({ ids: [], left: { missing: 1, copies: 0 } });
  });
});

describe('trash confirmations', () => {
  it('moves nothing while a scan runs, and says why', async () => {
    api.nodeDetails.mockResolvedValue({ node: { ...root, id: 4 }, path: 'C:\\demo' });
    useAppStore.getState().beginScan('C');
    await useFileActions.getState().requestTrash(1, 4);
    expect(useFileActions.getState()).toMatchObject({ confirm: null, trashing: false });
    expect(useFileActions.getState().notice).toMatch(/^A scan is running\./);
    expect(api.moveNodeToTrash).not.toHaveBeenCalled();
  });

  it('moves a batch immediately when confirmations are disabled', async () => {
    resetSettingsStore({ confirm_before_trash: false });
    api.moveNodesToTrash.mockResolvedValue({
      moved: [], failed: [], stopped: false, bytes: 0, files: 0, dirs: 0,
    });
    useDiscardPile.getState().add([4, 5]);
    await settle();
    await useDiscardPile.getState().requestMoveAll();
    expect(useDiscardPile.getState().confirming).toBeNull();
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
    expect(api.listDrives).not.toHaveBeenCalled();
    finish({ bytes: 1, files: 1, dirs: 0, parent: 0, next: null });
    await first;
    expect(api.listDrives).toHaveBeenCalledTimes(1);
    // Free again once the first move is over.
    void useFileActions.getState().requestTrash(1, 5);
    await settle();
    expect(api.moveNodeToTrash).toHaveBeenCalledTimes(2);
    finish({ bytes: 1, files: 1, dirs: 0, parent: 0, next: null });
    await settle();
  });

  it.each(['incomplete', 'in_cloud'])(
    'asks about a single item that is %s, even with confirmations turned off',
    async (mark) => {
      resetSettingsStore({ confirm_before_trash: false });
      api.nodeDetails.mockResolvedValue({ node: { ...root, id: 4 }, path: 'C:\\demo', [mark]: true });
      await useFileActions.getState().requestTrash(1, 4);
      expect(api.moveNodeToTrash).not.toHaveBeenCalled();
      expect(useFileActions.getState().confirm?.details.node.id).toBe(4);
    },
  );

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
