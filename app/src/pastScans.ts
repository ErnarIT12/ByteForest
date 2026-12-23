/** The scans that this computer remembers, kept fresh for the Scan history screen. */
import { create } from 'zustand';
import { listPastScans, onSnapshotsChanged, type PastScan } from './api';

interface PastScansState {
  list: PastScan[];
  /** Reloads the list; a failure keeps the previous one (the feature is a convenience). */
  refresh(): Promise<void>;
}

/** Ensures out-of-order `listPastScans` responses cannot overwrite a newer list. */
let refreshSeq = 0;

export const usePastScans = create<PastScansState>()((set) => ({
  list: [],
  refresh: async () => {
    const seq = ++refreshSeq;
    try {
      const list = await listPastScans();
      if (seq === refreshSeq) set({ list });
    } catch {
      /* Keep what is shown. */
    }
  },
}));

/** Loads the list now and again whenever the back end says it changed; returns the cleanup. */
export function watchPastScans(): () => void {
  let active = true;
  const refresh = () => {
    if (active) void usePastScans.getState().refresh();
  };
  refresh();
  const subscription = onSnapshotsChanged(refresh).catch(() => () => {});
  return () => {
    active = false;
    void subscription.then((unlisten) => unlisten());
  };
}
