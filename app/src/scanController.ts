/** Glue between the IPC layer and the store: starting, cancelling and listening to scans. */
import {
  cancelScan,
  pickFolder,
  isElevated,
  listUserFolders,
  restartElevated,
  takeStartupScan,
  onScanDone,
  onScanError,
  onScanProgress,
  startScan,
} from './api';
import { refreshDrives } from './drives';
import { driveLetterOf, isAcceptableStartupTarget, isDeclined } from './elevation';
import { useFileActions } from './fileActions';
import { heldBy } from './interlock';
import { locationOf, scanTargetFor } from './scanTargets';
import { acceptEvent, useAppStore } from './store';
import { strings } from './strings';

/** Whether items are being moved, which a scan would break off. Says so then. */
function mustWait(): boolean {
  if (heldBy() !== 'moving') return false;
  useFileActions.getState().setNotice(strings.moveRunning);
  return true;
}

let choosing = false;

/** Scans a folder the user chooses. Nothing happens while the dialog is open already. */
export async function chooseFolderAndScan(): Promise<void> {
  if (choosing || mustWait()) return;
  choosing = true;
  try {
    const folder = await pickFolder();
    if (folder) void scanFolder(folder);
  } catch (error) {
    useAppStore.getState().reportProblem(strings.chooseFolderFailed, error);
  } finally {
    choosing = false;
  }
}

/** Selects the location `value` and scans it. */
export async function scanLocation(value: string): Promise<void> {
  if (mustWait()) return;
  useAppStore.getState().setTarget(value);
  await runScan(scanTargetFor(value));
}

/** Selects the folder or drive at `path` and scans it. */
export const scanFolder = (path: string) => scanLocation(locationOf(path));

/** Counts `startScan` calls so that only the latest one's id becomes current. */
let requestSeq = 0;

/** Starts scanning `target`: a drive root ("C:") or a folder path. It is stored as given. */
export async function runScan(target: string): Promise<void> {
  if (mustWait()) return;
  const store = useAppStore.getState();
  const request = ++requestSeq;
  store.beginScan(target);
  try {
    const id = await startScan(target);
    if (request === requestSeq) useAppStore.getState().scanResolved(id);
    else useAppStore.getState().noteScanId(id, target);
  } catch (error) {
    if (request === requestSeq) useAppStore.getState().scanFailedToStart(error);
  }
}

/**
 * What a click on a location does. Its live result goes on screen without a new scan, and so
 * does a scan of it that runs. Anything else is scanned.
 */
export function openLocation(value: string): void {
  const target = scanTargetFor(value);
  const { resultTarget, resultSource, scanning, scanTarget } = useAppStore.getState();
  const shown = resultTarget === target && resultSource.kind === 'live';
  if (shown || (scanning && scanTarget === target)) {
    useAppStore.getState().setTarget(value);
    useAppStore.setState({ resultView: 'map' });
  } else {
    void scanLocation(value);
  }
}

/** Scans the shown location again; on the overview, reads the drives again. */
export function refresh(): void {
  const { resultView, resultTarget, resultSource, scanning } = useAppStore.getState();
  if (resultView === 'overview') void refreshDrives();
  else if (resultView !== 'settings' && resultTarget !== null && resultSource.kind === 'live' && !scanning) {
    void runScan(resultTarget);
  }
}

/** Asks the back end to stop the running scan; the outcome arrives as a "cancelled" error. */
export function stopScan(): void {
  cancelScan().catch((error: unknown) => useAppStore.getState().reportProblem(strings.stopScanFailed, error));
}

/**
 * Restarts the app as administrator, passing `target` (a drive root such as "C:" or "C") to
 * scan afterwards. Refusing the UAC prompt is not an error. On success the process exits, so
 * `elevating` stays set to avoid the button flickering back.
 */
export async function requestElevation(target: string): Promise<void> {
  if (useAppStore.getState().elevating || mustWait()) return;
  useAppStore.getState().setElevating(true);
  const letter = driveLetterOf(target);
  try {
    await restartElevated(letter !== null ? `${letter}:` : target);
  } catch (error) {
    useAppStore.getState().setElevating(false);
    if (!isDeclined(error)) useAppStore.getState().reportProblem(strings.elevateFailed, error);
  }
}

/** Resolves once the scan event listeners are registered; set by `listenToScanEvents`. */
let listenersReady: Promise<unknown> = Promise.resolve();

/** Starts the scan requested with `--scan` after an elevated restart, if any. */
async function runStartupScan(): Promise<void> {
  let requested: string | null;
  try {
    requested = await takeStartupScan();
  } catch {
    return;
  }
  if (!requested) return;
  if (!isAcceptableStartupTarget(requested)) {
    console.warn(`Ignoring --scan value that is not a drive or an absolute path: ${requested}`);
    return;
  }
  const letter = driveLetterOf(requested);
  const store = useAppStore.getState();
  if (letter !== null && store.drives?.some((d) => d.letter?.toUpperCase() === letter)) {
    store.setTarget(letter);
  } else if (letter === null) {
    store.setTarget(requested.trim());
  }
  // Events of the scan must not be missed, so wait until the listeners are registered.
  await listenersReady.catch(() => {});
  await runScan(letter !== null ? `${letter}:` : requested.trim());
}

/** Loads the drive list and the elevation flag. */
export function loadEnvironment(): void {
  const store = useAppStore.getState();
  void refreshDrives().then(runStartupScan);
  isElevated().then(store.setElevated, () => store.setElevated(false));
  // Quick locations are a convenience; without them the sidebar just lists the drives.
  listUserFolders().then(store.setUserFolders, () => {});
}

/**
 * Subscribes to the scan events. The promise resolves, once every listener settles, to an
 * idempotent cleanup function. Passing `signal` suppresses callbacks immediately on unmount
 * and unsubscribes as soon as pending registrations settle.
 */
export function listenToScanEvents(signal?: { cancelled: boolean }): Promise<() => void> {
  const store = useAppStore.getState();
  let active = true;
  const isActive = () => active && !signal?.cancelled;
  const ready = Promise.allSettled([
    onScanProgress((p) => {
      if (isActive()) store.handleProgress(p);
    }),
    onScanDone((d) => {
      if (!isActive()) return;
      const accepted = acceptEvent(useAppStore.getState().gate, d.scan_id);
      store.handleDone(d);
      // Free space may have changed since start-up; keep "used of total" current.
      if (accepted) void refreshDrives();
    }),
    onScanError((e) => {
      if (isActive()) store.handleError(e);
    }),
  ]).then((settled): (() => void) => {
    const unlisteners: (() => void)[] = [];
    for (const item of settled) {
      if (item.status === 'fulfilled') unlisteners.push(item.value);
    }
    const stop = () => {
      active = false;
      for (const unlisten of unlisteners) unlisten();
      unlisteners.length = 0;
    };
    if (signal?.cancelled) stop();
    return stop;
  });
  listenersReady = ready;
  return ready;
}
