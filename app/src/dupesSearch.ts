/**
 * The duplicate search: what to look for and how the running one is doing. It lives apart from
 * its view, so looking at something else neither ends a search nor loses its filters.
 */
import { create } from 'zustand';
import {
  DUPES_CANCELLED,
  cancelDuplicates,
  onDupesDone,
  onDupesError,
  onDupesProgress,
  startDuplicates,
  type DuplicateFilter,
  type FileCategory,
  type HashProgress,
} from './api';
import { DEFAULT_MIN_SIZE, type KeepRule } from './dupesModel';
import { messageOf } from './problems';
import { useAppStore } from './store';
import { strings } from './strings';

/** The folder a search is limited to, in the scan it belongs to. */
export interface DupesScope {
  scanId: number;
  id: number;
  name: string;
}

interface DupesFilters {
  name: string;
  minSize: number;
  category: FileCategory | '';
  /** Null as long as the setting decides. */
  includeHidden: boolean | null;
  scope: DupesScope | null;
}

interface RunningSearch {
  /** Chosen here, so that events can be told apart before the back end has answered. */
  id: number;
  /** Settles once the back end knows the search. */
  started: Promise<void>;
  progress: HashProgress | null;
  cancelling: boolean;
}

interface DupesSearch extends DupesFilters {
  job: RunningSearch | null;
  /** Why the last search ended without a result. */
  error: string | null;
  /** What the last finished search found; a new object per search. */
  found: { groups: number; bytes: number } | null;
  /** The rule that was chosen last for the copies to keep. */
  keep: KeepRule | null;

  /** Asks another question, which ends a search that would answer the old one. */
  change(filters: Partial<DupesFilters>): void;
  /** Searches the live scan `scanId`, unless a search runs already. */
  start(scanId: number, filter: DuplicateFilter): Promise<void>;
  cancel(): void;
}

/** The number of the latest search. The clock keeps it unique when the page is loaded again. */
let latest = Date.now();

function stop({ id, started }: RunningSearch): void {
  started.then(() => cancelDuplicates(id)).catch(() => {});
}

export const useDupesSearch = create<DupesSearch>()((set, get) => ({
  name: '',
  minSize: DEFAULT_MIN_SIZE,
  category: '',
  includeHidden: null,
  scope: null,
  job: null,
  error: null,
  found: null,
  keep: null,

  change: (filters) => {
    const { job } = get();
    if (job) stop(job);
    set({ ...filters, job: null, error: null });
  },

  start: async (scanId, filter) => {
    if (get().job) return;
    const id = ++latest;
    const started = startDuplicates(scanId, id, filter);
    set({
      includeHidden: filter.include_hidden,
      job: { id, started, progress: null, cancelling: false },
      error: null,
    });
    try {
      await started;
    } catch (error) {
      if (get().job?.id === id) set({ job: null, error: messageOf(error) });
    }
  },

  cancel: () => {
    const { job } = get();
    if (!job || job.cancelling) return;
    set({ job: { ...job, cancelling: true } });
    stop(job);
  },
}));

/** Opens the duplicate finder for `folder`, or for the whole scan when that is its root. */
export function openDupesIn(folder: { id: number; name: string }): void {
  const { resultScanId, rootId } = useAppStore.getState();
  if (resultScanId === null) return;
  const { scope, change } = useDupesSearch.getState();
  const wanted = folder.id === rootId ? null : { scanId: resultScanId, ...folder };
  if (scope?.scanId !== wanted?.scanId || scope?.id !== wanted?.id) change({ scope: wanted });
  useAppStore.setState({ resultView: 'dupes' });
}

/** Subscribes to the events of the searches; resolves to a function that unsubscribes. */
export async function listenToDupesEvents(): Promise<() => void> {
  /** The running search if `jobId` is about it. */
  const current = (jobId: number) => {
    const { job } = useDupesSearch.getState();
    return job?.id === jobId ? job : null;
  };
  const set = useDupesSearch.setState;
  const settled = await Promise.allSettled([
    onDupesProgress(({ job_id, progress }) => {
      const job = current(job_id);
      if (job) set({ job: { ...job, progress } });
    }),
    onDupesDone(({ job_id, total_groups, reclaimable_bytes }) => {
      if (!current(job_id)) return;
      set({ job: null, error: null, found: { groups: total_groups, bytes: reclaimable_bytes } });
    }),
    onDupesError(({ job_id, message }) => {
      const job = current(job_id);
      if (!job) return;
      const interrupted = job.cancelling ? null : strings.dupesInterrupted;
      set({ job: null, error: message === DUPES_CANCELLED ? interrupted : message });
    }),
  ]);
  const unlisteners = settled.flatMap((item) => (item.status === 'fulfilled' ? [item.value] : []));
  return () => unlisteners.forEach((unlisten) => unlisten());
}
