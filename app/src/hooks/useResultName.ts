import { locationScanned } from '../locations';
import { useAppStore, type AppStore } from '../store';

type Places = Pick<AppStore, 'drives' | 'userFolders'>;

/** What the location that was scanned as `target` is called: "C: System", "Downloads" or the name of a folder. */
const nameOf = (target: string | null, { drives, userFolders }: Places): string =>
  (target === null ? '' : locationScanned(target, drives ?? [], userFolders).name);

/** What the location on the screen is called. */
export const resultName = (s: AppStore): string => nameOf(s.resultTarget, s);
export const useResultName = (): string => useAppStore(resultName);

/** What the location that is being scanned is called. */
export const useScanName = (): string => useAppStore((s) => nameOf(s.scanTarget, s));
