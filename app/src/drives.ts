/** Keeps the list of drives, with their free space, up to date. */
import { listDrives } from './api';
import { messageOf } from './problems';
import { useAppStore } from './store';

/** Coming back to the window asks again only when the last answer is older than this. */
const RETURN_AGE_MS = 15_000;

/** Counts the requests, so that a slow answer does not replace a newer one. */
let newest = 0;
let askedAt = Number.NEGATIVE_INFINITY;

/** Reloads the drives. A failure is shown only while there is no list to keep. */
export async function refreshDrives(): Promise<void> {
  const turn = ++newest;
  askedAt = Date.now();
  try {
    const drives = await listDrives();
    if (turn === newest) useAppStore.getState().setDrives(drives);
  } catch (error) {
    const store = useAppStore.getState();
    if (turn === newest && !store.drives?.length) store.setDrivesError(messageOf(error));
  }
}

/** Makes the next return to the window read the drives, however short a while ago that was. */
export function drivesMayChange(): void {
  askedAt = Number.NEGATIVE_INFINITY;
}

/** For the moment the window is used again: other programs may have freed or filled space. */
export function refreshDrivesOnReturn(): void {
  if (useAppStore.getState().scanning || Date.now() - askedAt < RETURN_AGE_MS) return;
  void refreshDrives();
}
