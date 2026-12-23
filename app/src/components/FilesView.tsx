import { useRef } from 'react';
import type { NodeView } from '../api';
import { useFileSearch } from '../fileSearch';
import { useSearchResults } from '../hooks/useSearchResults';
import { hasFilters, summaryText } from '../searchModel';
import { canChangeDisk } from '../snapshotsModel';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { FileFilters } from './FileFilters';
import { FileTable } from './FileTable';
import { ScanTotals } from './ScanTotals';
import { SelectionFooter } from './SelectionFooter';
import { SnapshotBanner } from './SnapshotBanner';

/** The Largest files screen: the files or folders of the whole result, filtered and sorted. */
export function FilesView({ scanId, root, opening, navigationError, onOpen }: {
  scanId: number;
  root: NodeView;
  /** The tree is on its way to an item that was clicked. */
  opening: boolean;
  navigationError: string | null;
  onOpen: (id: number) => void;
}) {
  const live = useAppStore((s) => canChangeDisk(s.resultSource));
  const filtered = useFileSearch(hasFilters);
  const { found, error } = useSearchResults(scanId);
  const panel = useRef<HTMLElement>(null);
  const failure = navigationError ?? error;
  const summary = found ? summaryText(found, found.kind === 'folders', found.sort)
    : error === null && strings.searchLoading;
  return (
    <main className="explorer files-view">
      <header className="scan-heading">
        <h1>{strings.filesTitle}</h1>
        <ScanTotals root={root} />
      </header>
      <section ref={panel} className="files-panel" aria-label={strings.filesTitle}>
        <SnapshotBanner />
        <FileFilters scanId={scanId} />
        <div className="file-status">
          <p role="status">{opening ? strings.searchLocating : summary}</p>
          {filtered && (
            <button type="button" className="btn" onClick={() => {
              useFileSearch.getState().reset();
              // The button goes away. The next thing to do is another filter.
              panel.current?.querySelector('input')?.focus();
            }}>
              {strings.searchReset}
            </button>
          )}
        </div>
        {failure !== null && <p className="file-alert" role="alert">{failure}</p>}
        {found && found.total > 0 && (
          <FileTable scanId={scanId} found={found} live={live} onOpen={onOpen} />
        )}
        {live && <SelectionFooter />}
      </section>
    </main>
  );
}
