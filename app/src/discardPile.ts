/**
 * The Discard Pile: nodes queued for a batch move to the Recycle Bin / Trash. The queue only
 * holds node ids of the shown scan result; the backend describes them (`discardSummary`) and
 * does the move (`moveNodesToTrash`). Queuing deletes nothing.
 */
import { create } from 'zustand';
import {
  cancelTrash,
  discardSummary,
  locateNode,
  moveNodesToTrash,
  onTrashProgress,
  type DiscardSummary,
  type Protection,
  type TrashProgress,
} from './api';
import { recallQueue, rememberQueue, type QueueLoss } from './discardMemory';
import { addIds, affectsMore, pruneIds, removeId, removeIds, type DiscardOutcome } from './discardModel';
import { refreshDrives } from './drives';
import { useSettingsStore } from './hooks/useSettings';
import { canChangeDisk, moveBlockedReason } from './snapshotsModel';
import { useAppStore } from './store';

interface DiscardState {
  /** Scan result the queue belongs to; null while there is none. */
  scanId: number | null;
  /** The location that scan is of; null for a snapshot, where nothing can be queued. */
  location: string | null;
  ids: readonly number[];
  idSet: ReadonlySet<number>;
  /** Backend description of the queue; null until the first answer. */
  summary: DiscardSummary | null;
  /** One file of every duplicate group of which no copy would stay. */
  lastCopyIds: ReadonlySet<number>;
  /** What the open confirmation is about: exactly these items move when it is accepted. */
  confirming: DiscardSummary | null;
  /** A batch is being moved. */
  busy: boolean;
  /** Set between a request to stop the batch and its end. */
  stopping: boolean;
  progress: TrashProgress | null;
  outcome: DiscardOutcome | null;
  /** The last protected place someone tried to queue; a new object per attempt. */
  refusal: { name: string; protection: Protection } | null;
  /** What the last new scan of this location cost the queue. */
  left: QueueLoss | null;

  has(id: number): boolean;
  add(ids: readonly number[]): void;
  remove(id: number): void;
  /** Removes `toRemove` and adds `toAdd` in a single batch refresh. */
  updateBatch(toAdd: readonly number[], toRemove: readonly number[]): void;
  clear(): void;
  /**
   * Ties the queue to the shown result. A new scan of the same `location` brings back what was
   * queued there; another location or a snapshot (null) has a queue of its own.
   */
  bindScan(scanId: number | null, location: string | null): void;
  /**
   * Asks the backend which queued items still exist and prunes the others. Resolves with the
   * description of the queue as it is now, or null when there is nothing to describe.
   */
  refresh(): Promise<DiscardSummary | null>;
  /** Describes the queue afresh, then asks for confirmation or moves it at once. */
  requestMoveAll(): Promise<void>;
  cancelMoveAll(): void;
  confirmMoveAll(): Promise<void>;
  /** Ends the running batch before its next item. */
  stopMoveAll(): void;
  dismissOutcome(): void;
}

const emptyQueue = {
  ids: [] as readonly number[],
  idSet: new Set<number>() as ReadonlySet<number>,
  summary: null,
  lastCopyIds: new Set<number>() as ReadonlySet<number>,
  confirming: null,
  refusal: null,
  left: null,
};
const idle = { busy: false, stopping: false, progress: null };

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The path root..selection, to tell whether the selection goes with something above it. */
async function selectionChain(scanId: number): Promise<number[] | null> {
  const selected = useAppStore.getState().selectedId;
  if (selected === null) return null;
  try {
    return (await locateNode(scanId, selected)).map((step) => step.id);
  } catch {
    return null;
  }
}

const nothing = Promise.resolve<DiscardSummary | null>(null);

/** The newest `refresh`. An older one answers with it: only it knows the queue as it is now. */
let newest = { turn: 0, answer: nothing };
/** Makes the refreshes that are still under way answer with nothing. */
const dropRefreshes = () => {
  newest = { turn: newest.turn + 1, answer: nothing };
};

export const useDiscardPile = create<DiscardState>()((set, get) => {
  const setIds = (ids: readonly number[]) => {
    if (ids === get().ids) return;
    // An open confirmation is about the queue as it was.
    set({ ids, idSet: new Set(ids), confirming: null });
    void get().refresh();
  };

  /** Asks the backend about the queue and drops what it does not list. */
  const describeQueue = async (turn: number): Promise<DiscardSummary | null> => {
    const { scanId, ids } = get();
    if (scanId === null || ids.length === 0) {
      set({ summary: null, lastCopyIds: emptyQueue.lastCopyIds });
      return null;
    }
    // An error means that the scan changed under us; `bindScan` resets the queue.
    const summary = await discardSummary(scanId, [...ids]).catch(() => null);
    if (newest.turn !== turn) return newest.answer;
    if (!summary) return null;
    const pruned = pruneIds(ids, summary);
    const [refused] = summary.refused;
    set({
      summary,
      lastCopyIds: new Set(summary.last_copies.map((file) => file.id)),
      ids: pruned,
      idSet: pruned === ids ? get().idSet : new Set(pruned),
      ...(refused && { refusal: { name: refused.name, protection: refused.protection } }),
    });
    return summary;
  };

  /** Queues again what was queued at `location` before, as far as the new scan has it. */
  const bringBack = async (scanId: number, location: string) => {
    const before = await recallQueue(location, scanId);
    if (!before || get().scanId !== scanId) return;
    setIds(addIds(get().ids, before.ids, useAppStore.getState().rootId));
    if (before.loss.missing + before.loss.copies > 0) set({ left: before.loss });
  };

  /** Moves exactly the items of `described`, which is what the user has seen and accepted. */
  const move = async (described: DiscardSummary) => {
    const { scanId, busy } = get();
    if (scanId === null || busy || described.count === 0) return;
    const nodes = described.items.map((item) => item.id);
    set({
      confirming: null,
      outcome: null,
      left: null,
      busy: true,
      stopping: false,
      progress: { done: 0, total: nodes.length },
    });
    const chain = await selectionChain(scanId);
    const unlisten = await onTrashProgress(({ scan_id, done, total }) => {
      if (scan_id === scanId) set({ progress: { done, total } });
    }).catch(() => () => {});
    let outcome: DiscardOutcome = { moved: 0, bytes: 0, failed: [], stopped: true, error: null };
    try {
      // Stopped before the backend heard of the batch: nothing to do.
      if (!get().stopping) {
        const result = await moveNodesToTrash(scanId, nodes);
        // One pass over the UI state, even for hundreds of items.
        if (useAppStore.getState().resultScanId === scanId) {
          useAppStore.getState().applyBatchRemoval(result, chain);
        }
        if (get().scanId === scanId) {
          const rest = removeIds(get().ids, new Set(result.moved.map((item) => item.id)));
          set({ ids: rest, idSet: new Set(rest) });
        }
        outcome = {
          moved: result.moved.length,
          bytes: result.bytes,
          failed: result.failed,
          stopped: result.stopped,
          error: null,
        };
      }
    } catch (error) {
      outcome = { ...outcome, stopped: false, error: message(error) };
    } finally {
      unlisten();
    }
    void refreshDrives();
    // First the shorter list, then the result: both change in one step for the user.
    await get().refresh();
    set({ ...idle, outcome });
  };

  return {
    ...emptyQueue,
    ...idle,
    scanId: null,
    location: null,
    outcome: null,

    has: (id) => get().idSet.has(id),

    add: (ids) => {
      if (get().scanId === null || get().busy) return;
      // A snapshot view is read-only: nothing in it may be queued for deletion.
      if (!canChangeDisk(useAppStore.getState().resultSource)) return;
      setIds(addIds(get().ids, ids, useAppStore.getState().rootId));
    },

    remove: (id) => {
      if (get().busy) return;
      setIds(removeId(get().ids, id));
    },

    updateBatch: (toAdd, toRemove) => {
      if (get().scanId === null || get().busy) return;
      let next = toRemove.length > 0 ? removeIds(get().ids, new Set(toRemove)) : get().ids;
      if (toAdd.length > 0 && canChangeDisk(useAppStore.getState().resultSource)) {
        next = addIds(next, toAdd, useAppStore.getState().rootId);
      }
      setIds(next);
    },

    clear: () => {
      if (get().busy) return;
      dropRefreshes();
      set({ ...emptyQueue, idSet: new Set(), outcome: null });
    },

    bindScan: (scanId, location) => {
      const shown = get();
      if (shown.scanId === scanId) return;
      if (shown.location !== null) rememberQueue(shown.location, shown.idSet, shown.summary);
      dropRefreshes();
      // A batch that is still running ends on its own and reports then.
      set({ ...emptyQueue, idSet: new Set(), scanId, location });
      if (scanId !== null && location !== null) void bringBack(scanId, location);
    },

    refresh: () => {
      const turn = newest.turn + 1;
      const answer = describeQueue(turn);
      newest = { turn, answer };
      return answer;
    },

    requestMoveAll: async () => {
      if (get().busy || moveBlockedReason(useAppStore.getState())) return;
      const described = await get().refresh();
      if (!described || described.count === 0 || get().busy) return;
      const { confirm_before_trash } = useSettingsStore.getState().settings;
      // Losing every copy of a file, or more than the list shows, is worth a question
      // whatever the setting says.
      if (confirm_before_trash || described.last_copies_total > 0 || described.items.some(affectsMore)) {
        set({ confirming: described, outcome: null });
      } else {
        await move(described);
      }
    },

    cancelMoveAll: () => set({ confirming: null }),

    confirmMoveAll: async () => {
      const { confirming } = get();
      if (confirming) await move(confirming);
    },

    stopMoveAll: () => {
      if (!get().busy || get().stopping) return;
      set({ stopping: true });
      cancelTrash().catch(() => set({ stopping: false }));
    },

    dismissOutcome: () => set({ outcome: null }),
  };
});

/** Adds `id` to the pile, or removes it when it is queued already. */
export function toggleQueued(id: number): void {
  const pile = useDiscardPile.getState();
  if (pile.has(id)) pile.remove(id);
  else pile.add([id]);
}

/** Selects a queued item in the folder tree and the map (like opening a search result). */
export async function revealQueued(id: number): Promise<void> {
  const scanId = useDiscardPile.getState().scanId;
  if (scanId === null) return;
  try {
    const steps = await locateNode(scanId, id);
    useAppStore.getState().revealSearchResult(scanId, steps, { showTree: true });
  } catch {
    // The item is gone; the next refresh drops it from the pile.
    void useDiscardPile.getState().refresh();
  }
}
