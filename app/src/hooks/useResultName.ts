import { locationScanned } from '../locations';
import { useAppStore } from '../store';

/** What the location on the screen is called: "C: System", "Downloads" or the name of a folder. */
export const useResultName = (): string => useAppStore(({ resultTarget, drives, userFolders }) =>
  (resultTarget === null ? '' : locationScanned(resultTarget, drives ?? [], userFolders).name));
