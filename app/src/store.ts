/**
 * Application state (zustand): the scan lifecycle, the shown tree and the
 * focus / selection shared by the folder tree, the treemap and the breadcrumbs.
 *
 * Actions here never call IPC; `scanController.ts` does that and feeds results in.
 */
import { create } from 'zustand';
import type {
  BaselineInfo,
  BatchTrashResult,
  ExcludedInfo,
  LocationStep,
  NodeView,
  OpenedSnapshot,
  ResultSource,
  ScanDone,
  ScanErrorEvent,
  ScanProgress,
  ScanStats,
  TrashResult,
  UserFolder,
  VolumeSummary,
} from './api';
import { locationScanned } from './locations';
import { loadMapView, saveMapView, type MapView } from './mapView';
import { messageOf, scanProblem, type Problem } from './problems';
import {
  addRecentScan, loadRecentScans, saveRecentScans, withoutRecentScan, type RecentScan,
} from './recentScans';
import { locationOf } from './scanTargets';
import { orderUserFolders } from './sidebarModel';

/** Asks the folder tree to re-read the pages of `parentId` and its ancestors after a removal. */
export interface TreeInvalidation {
  seq: number;
  /** The removed node. */
  nodeId: number;
  parentId: number;
  /** A batch removal: refresh every loaded folder, not only the chain of one parent. */
  all?: boolean;
}

/** One entry of the focus path (root first). */
export interface Crumb {
  id: number;
  name: string;
}

/**
 * Which scan ids the UI listens to. Events of a new scan can arrive before `startScan`
 * resolves with its id, so while `pending` any id newer than `lastKnown` is accepted;
 * once resolved, only `current` is.
 */
export interface ScanGate {
  pending: boolean;
  current: number | null;
  /** Highest scan id seen so far (resolved or finished). */
  lastKnown: number;
}

/** Whether an event tagged `scanId` belongs to the scan the UI is waiting for. */
export function acceptEvent(gate: ScanGate, scanId: number): boolean {
  if (gate.pending) return scanId > gate.lastKnown;
  return gate.current !== null && scanId === gate.current;
}

/** A request for the folder tree to expand `path` (root first) and scroll to its end. */
export interface RevealRequest {
  path: number[];
  seq: number;
  positions?: (number | null)[];
  filename?: string;
  /** Brings the folder tree on screen if the map or the list of changes has its place. */
  showTree?: boolean;
}

interface AppState {
  drives: VolumeSummary[] | null;
  drivesError: string | null;
  /** Desktop, Downloads and Documents of the user, in display order. */
  userFolders: UserFolder[];
  /** The last scan of every location, newest first (persisted). */
  recentScans: RecentScan[];
  /** Active screen in the main workspace (`overview` is the landing dashboard). */
  resultView: 'overview' | 'map' | 'files' | 'dupes' | 'cleanup' | 'history' | 'settings';
  mapView: MapView;
  /** Location picked in the sidebar: a drive letter ("C") or a folder path. */
  target: string | null;
  elevated: boolean | null;
  isMac: boolean;

  scanning: boolean;
  /** Exact target of the running scan: "C:" or a folder path. */
  scanTarget: string | null;
  scanStartedAt: number | null;
  /** The view that was open when it began. */
  scanView: AppState['resultView'];
  progress: ScanProgress | null;
  gate: ScanGate;
  /** Id of the last scan that finished (done or error). */
  lastFinished: number;
  /** How the last scan ended, for screen reader announcements. */
  lastOutcome: 'done' | 'cancelled' | 'failed' | null;

  /** Result being shown. */
  stats: ScanStats | null;
  /** What the exclusion settings cut out of the shown result, if anything. */
  excluded: ExcludedInfo | null;
  root: NodeView | null;
  rootId: number | null;
  /** Exact target of the shown result: "C:" or a folder path. */
  resultTarget: string | null;
  resultScanId: number | null;
  /** Where the shown result came from; a snapshot is read-only. */
  resultSource: ResultSource;
  /** Bumped for every new result so views drop their caches. */
  generation: number;
  /** Snapshot the result is being compared with, or null. */
  baseline: BaselineInfo | null;
  /** Bumped whenever `baseline` is set or cleared, so the folder tree refetches its loaded pages in place. */
  baselineSeq: number;

  focusId: number | null;
  focusPath: Crumb[];
  selectedId: number | null;
  reveal: RevealRequest | null;
  /** Last removal; the folder tree refreshes its cached pages when `seq` changes. */
  invalidation: TreeInvalidation | null;
  /** What went wrong last, until it is dismissed or another scan starts. */
  problem: Problem | null;
  /** Waiting for the UAC prompt of a restart as administrator. */
  elevating: boolean;
  /** The post-scan elevation hint was closed (reset by the next scan). */
  elevationBarDismissed: boolean;
}

interface AppActions {
  setDrives(drives: VolumeSummary[]): void;
  setDrivesError(message: string): void;
  setTarget(letter: string): void;
  setUserFolders(folders: UserFolder[]): void;
  /** Drops the last scan of `target`, if it finished at `time` or that does not matter. */
  forgetRecentScan(target: string, time: number | null): void;
  setMapView(view: MapView): void;
  setElevated(elevated: boolean): void;

  /** `target` is exactly what is passed to `startScan` ("C:" or a folder path). */
  beginScan(target: string): void;
  scanResolved(scanId: number): void;
  /** A `startScan` call that was superseded by a newer one still tells us its id. */
  noteScanId(scanId: number): void;
  /** `error` is what `startScan` rejected with. */
  scanFailedToStart(error: unknown): void;
  handleProgress(p: ScanProgress): void;
  handleDone(d: ScanDone): void;
  handleError(e: ScanErrorEvent): void;
  /** Shows a snapshot opened from disk as the current (read-only) result. */
  handleOpened(o: OpenedSnapshot): void;

  /** Zooms to directory `id`. `path` (root..id) is needed unless `id` is already on the path. */
  setFocus(id: number, path?: Crumb[]): void;
  select(id: number | null): void;
  goUp(): void;
  /** Selects `path`'s last node and asks the tree to expand the path to it. */
  revealNode(path: number[]): void;
  /** Selects the item at the end of `steps` on the map and in the folder tree. */
  revealSearchResult(scanId: number, steps: LocationStep[]): void;
  /** Opens the folder at the end of `steps` on the map. Nothing is selected in it. */
  showFolder(scanId: number, steps: LocationStep[]): void;
  /** Applies a successful move to the trash: totals, focus, selection and view refresh. */
  applyRemoval(id: number, result: TrashResult): void;
  /**
   * Applies a batch move to the trash in one pass. `selectionChain` is the path root..selection
   * from before the move (null when unknown): the selection stays only when nothing on it was
   * removed.
   */
  applyBatchRemoval(result: BatchTrashResult, selectionChain: readonly number[] | null): void;
  /** Starts (info) or stops (null) comparing; views refetch to pick up the changes. */
  setBaseline(info: BaselineInfo | null): void;
  /** Shows that something else than a scan went wrong: `title` says what, `error` why. */
  reportProblem(title: string, error: unknown): void;
  dismissProblem(): void;
  setElevating(elevating: boolean): void;
  dismissElevationBar(): void;
  /** Back to the initial state (tests). */
  reset(): void;
}

export type AppStore = AppState & AppActions;

const initialState: AppState = {
  drives: null,
  drivesError: null,
  userFolders: [],
  recentScans: loadRecentScans(),
  mapView: loadMapView(),
  target: null,
  elevated: null,
  isMac: typeof navigator !== 'undefined' && /Macintosh/i.test(navigator.userAgent),
  scanning: false,
  scanTarget: null,
  scanStartedAt: null,
  scanView: 'overview',
  progress: null,
  gate: { pending: false, current: null, lastKnown: 0 },
  lastFinished: 0,
  lastOutcome: null,
  stats: null,
  excluded: null,
  root: null,
  rootId: null,
  resultTarget: null,
  resultScanId: null,
  resultSource: { kind: 'live' },
  generation: 0,
  baseline: null,
  baselineSeq: 0,
  focusId: null,
  focusPath: [],
  selectedId: null,
  reveal: null,
  invalidation: null,
  resultView: 'overview',
  problem: null,
  elevating: false,
  elevationBarDismissed: false,
};

/** Gate after scan `id` finished: no longer pending on it, and it is the newest known id. */
function finishedGate(gate: ScanGate, id: number): ScanGate {
  return { ...gate, lastKnown: Math.max(gate.lastKnown, id) };
}

/** The location a scan that ended early leaves selected: the shown one, if a result is shown. */
function targetAfterFailure({ resultTarget, target }: AppState): string | null {
  return resultTarget === null ? target : locationOf(resultTarget);
}

/** What to say about the scan that was going on when `error` came. */
function scanFailure({ scanTarget, drives, userFolders, elevated, isMac }: AppState, error: unknown): Problem {
  const target = scanTarget ?? '';
  const { name } = locationScanned(target, drives ?? [], userFolders);
  return scanProblem(error, { target, name, elevated, isMac });
}

/** A new scan of the shown location goes on where the user works; any other one opens the map. */
function viewAfterScan({ resultView, scanView, resultTarget, scanTarget }: AppState): AppState['resultView'] {
  // Whoever went to a view that is not about the result meanwhile is not called back.
  const left = resultView !== scanView && ['overview', 'history', 'settings'].includes(resultView);
  const again = resultTarget === scanTarget && resultView !== 'overview';
  return left || again ? resultView : 'map';
}

/**
 * The state patch shared by single and batch removals: smaller totals, a focus that leaves
 * removed folders, and a bumped generation so views drop their caches.
 */
function shrink(
  s: AppState,
  totals: { bytes: number; files: number; dirs: number },
  removed: ReadonlySet<number>,
): Partial<AppState> {
  const minus = (value: number, by: number) => Math.max(0, value - by);
  const root = s.root && {
    ...s.root,
    size: minus(s.root.size, totals.bytes),
    files: minus(s.root.files, totals.files),
    dirs: minus(s.root.dirs, totals.dirs),
  };
  const stats = s.stats && {
    ...s.stats,
    bytes: minus(s.stats.bytes, totals.bytes),
    files: minus(s.stats.files, totals.files),
    dirs: minus(s.stats.dirs, totals.dirs),
  };
  // A removed folder on (or above) the focus moves the focus to its parent.
  const at = s.focusPath.findIndex((c, i) => i > 0 && removed.has(c.id));
  const focusPath = at > 0 ? s.focusPath.slice(0, at) : s.focusPath;
  const focusMoved = focusPath !== s.focusPath;
  return {
    root,
    stats,
    // The scan got smaller by what was removed, so the net change since the snapshot did too.
    baseline: s.baseline && { ...s.baseline, total_delta: s.baseline.total_delta - totals.bytes },
    generation: s.generation + 1,
    focusPath,
    focusId: focusPath[focusPath.length - 1]?.id ?? s.focusId,
    reveal: focusMoved
      ? { path: focusPath.map((c) => c.id), seq: (s.reveal?.seq ?? 0) + 1 }
      : s.reveal,
  };
}

export const useAppStore = create<AppStore>()((set, get) => ({
  ...initialState,

  setDrives: (drives) =>
    set((s) => ({
      drives,
      drivesError: null,
      target: s.target ?? drives.find((d) => d.letter === 'C')?.letter ?? drives[0]?.path ?? drives[0]?.letter ?? null,
    })),
  setDrivesError: (message) => set({ drivesError: message, drives: [] }),
  setTarget: (letter) => set({ target: letter }),
  setUserFolders: (folders) => set({ userFolders: orderUserFolders(folders) }),
  forgetRecentScan: (target, time) => {
    const recentScans = withoutRecentScan(get().recentScans, target, time);
    saveRecentScans(recentScans);
    set({ recentScans });
  },
  setMapView: (view) => {
    saveMapView(view);
    set({ mapView: view });
  },
  setElevated: (elevated) => set({ elevated }),

  beginScan: (target) => {
    const { resultView, root } = get();
    // Whoever starts a scan in Settings wants to see it. The first one fills the map.
    const view = resultView === 'settings' || root === null ? 'map' : resultView;
    set((s) => ({
      resultView: view,
      scanView: view,
      scanning: true,
      scanTarget: target,
      scanStartedAt: Date.now(),
      progress: null,
      problem: null,
      elevationBarDismissed: false,
      gate: { ...s.gate, pending: true },
    }));
  },

  scanResolved: (scanId) =>
    set((s) => ({
      gate: { pending: false, current: scanId, lastKnown: Math.max(s.gate.lastKnown, scanId) },
      // The outcome may already have arrived while the call was pending.
      scanning: s.scanning && s.lastFinished !== scanId,
    })),

  noteScanId: (scanId) =>
    set((s) => ({ gate: { ...s.gate, lastKnown: Math.max(s.gate.lastKnown, scanId) } })),

  scanFailedToStart: (error) =>
    set((s) => ({
      scanning: false,
      target: targetAfterFailure(s),
      progress: null,
      problem: scanFailure(s, error),
      lastOutcome: 'failed',
      gate: { ...s.gate, pending: false },
    })),

  handleProgress: (p) => {
    const s = get();
    if (!s.scanning || !acceptEvent(s.gate, p.scan_id)) return;
    set({ progress: p });
  },

  handleDone: (d) => {
    const s = get();
    if (!acceptEvent(s.gate, d.scan_id)) return;
    const recentScans = s.scanTarget
      ? addRecentScan(s.recentScans, {
          target: s.scanTarget,
          label: d.root.name,
          finishedAt: d.finished_unix_ms,
          bytes: d.root.size,
        })
      : s.recentScans;
    if (recentScans !== s.recentScans) saveRecentScans(recentScans);
    set({
      recentScans,
      scanning: false,
      progress: null,
      gate: finishedGate(s.gate, d.scan_id),
      lastFinished: d.scan_id,
      lastOutcome: 'done',
      stats: d.stats,
      excluded: d.excluded && d.excluded.items > 0 ? d.excluded : null,
      root: d.root,
      rootId: d.root.id,
      resultTarget: s.scanTarget,
      target: s.scanTarget === null ? s.target : locationOf(s.scanTarget),
      resultScanId: d.scan_id,
      resultSource: { kind: 'live', finished_unix_ms: d.finished_unix_ms },
      generation: s.generation + 1,
      baseline: null,
      baselineSeq: s.baselineSeq + 1,
      focusId: d.root.id,
      focusPath: [{ id: d.root.id, name: d.root.name }],
      selectedId: null,
      reveal: null,
      invalidation: null,
      resultView: viewAfterScan(s),
    });
  },

  handleError: (e) => {
    const s = get();
    if (!acceptEvent(s.gate, e.scan_id)) return;
    const cancelled = e.cause === 'cancelled';
    set({
      scanning: false,
      target: targetAfterFailure(s),
      progress: null,
      gate: finishedGate(s.gate, e.scan_id),
      lastFinished: e.scan_id,
      lastOutcome: cancelled ? 'cancelled' : 'failed',
      problem: cancelled ? null : scanFailure(s, e),
    });
  },

  handleOpened: (o) => {
    const s = get();
    set({
      scanning: false,
      progress: null,
      problem: null,
      gate: { pending: false, current: o.scan_id, lastKnown: Math.max(s.gate.lastKnown, o.scan_id) },
      lastFinished: o.scan_id,
      lastOutcome: 'done',
      stats: {
        files: o.files,
        dirs: o.dirs,
        bytes: o.bytes,
        elapsed_ms: 0,
        method: 'Walk',
        fallback_reason: null,
        skipped_records: 0,
        errors: 0,
      },
      excluded: null,
      root: o.root,
      rootId: o.root.id,
      resultTarget: o.target,
      resultScanId: o.scan_id,
      resultSource: o.source,
      // "Scan" in the top bar then rescans what the snapshot shows.
      target: locationOf(o.target),
      generation: s.generation + 1,
      baseline: null,
      baselineSeq: s.baselineSeq + 1,
      focusId: o.root.id,
      focusPath: [{ id: o.root.id, name: o.root.name }],
      selectedId: null,
      reveal: null,
      invalidation: null,
      resultView: 'map',
    });
  },

  setFocus: (id, path) => {
    const s = get();
    let focusPath: Crumb[];
    if (path && path.length > 0 && path[path.length - 1].id === id) {
      focusPath = path;
    } else {
      const at = s.focusPath.findIndex((c) => c.id === id);
      if (at < 0) return;
      focusPath = s.focusPath.slice(0, at + 1);
    }
    set({
      focusId: id,
      focusPath,
      selectedId: null,
      reveal: { path: focusPath.map((c) => c.id), seq: (s.reveal?.seq ?? 0) + 1 },
    });
  },

  select: (id) => set({ selectedId: id }),

  goUp: () => {
    const s = get();
    if (s.focusPath.length <= 1) return;
    const left = s.focusPath[s.focusPath.length - 1];
    const focusPath = s.focusPath.slice(0, -1);
    set({ focusId: focusPath[focusPath.length - 1].id, focusPath, selectedId: left.id });
  },

  revealNode: (path) => {
    if (path.length === 0) return;
    set((s) => ({
      selectedId: path[path.length - 1],
      reveal: { path, seq: (s.reveal?.seq ?? 0) + 1 },
    }));
  },

  revealSearchResult: (scanId, steps) => {
    const s = get();
    if (s.resultScanId !== scanId || steps.length < 2) return;
    const file = steps[steps.length - 1];
    const focusPath = steps.slice(0, -1).map(({ id, name }) => ({ id, name }));
    set({
      resultView: 'map',
      selectedId: file.id,
      focusId: focusPath[focusPath.length - 1].id,
      focusPath,
      reveal: {
        path: steps.map((step) => step.id),
        positions: steps.map((step) => step.position),
        filename: file.name,
        showTree: true,
        seq: (s.reveal?.seq ?? 0) + 1,
      },
    });
  },

  showFolder: (scanId, steps) => {
    const s = get();
    if (s.resultScanId !== scanId || steps.length === 0) return;
    const focusPath = steps.map(({ id, name }) => ({ id, name }));
    set({
      resultView: 'map',
      selectedId: null,
      focusId: focusPath[focusPath.length - 1].id,
      focusPath,
      reveal: {
        path: steps.map((step) => step.id),
        positions: steps.map((step) => step.position),
        seq: (s.reveal?.seq ?? 0) + 1,
      },
    });
  },

  applyRemoval: (id, result) => {
    const s = get();
    if (!s.root) return;
    set({
      ...shrink(s, result, new Set([id])),
      // Never the parent: the next Shift+Delete would then take the whole folder.
      selectedId: result.next,
      invalidation: { seq: (s.invalidation?.seq ?? 0) + 1, nodeId: id, parentId: result.parent },
    });
  },

  applyBatchRemoval: (result, selectionChain) => {
    const s = get();
    if (!s.root || result.moved.length === 0) return;
    const removed = new Set(result.moved.map((m) => m.id));
    const kept = selectionChain !== null && !selectionChain.some((id) => removed.has(id));
    const first = result.moved[0];
    set({
      ...shrink(s, result, removed),
      selectedId: kept ? s.selectedId : null,
      invalidation: {
        seq: (s.invalidation?.seq ?? 0) + 1,
        nodeId: first.id,
        parentId: first.parent,
        all: true,
      },
    });
  },

  setBaseline: (info) =>
    set((s) => ({ baseline: info, baselineSeq: s.baselineSeq + 1, generation: s.generation + 1 })),

  reportProblem: (title, error) => set({ problem: { title, text: messageOf(error) } }),
  dismissProblem: () => set({ problem: null }),
  setElevating: (elevating) => set({ elevating }),
  dismissElevationBar: () => set({ elevationBarDismissed: true }),
  reset: () => set(initialState),
}));
