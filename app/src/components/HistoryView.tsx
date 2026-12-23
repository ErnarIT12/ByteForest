import { useEffect, useRef } from 'react';
import type { ChangeEntry } from '../api';
import { comparisonText } from '../diffView';
import { stopComparing } from '../snapshots';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { ChangesList } from './ChangesList';
import { RecentScans } from './RecentScans';
import { SnapshotsMenu } from './SnapshotsMenu';

/** Changes listed above the saved scans before "Show all". */
const FIRST_CHANGES = 10;

/** The Scan history screen: the comparison, if there is one, above the saved scans. */
export function HistoryView({ scanId, opening, navigationError, onOpen }: {
  scanId: number;
  opening: boolean;
  navigationError: string | null;
  onOpen: (change: ChangeEntry) => void;
}) {
  const baseline = useAppStore((s) => s.baseline);
  const target = useAppStore((s) => s.resultTarget);
  const seq = useAppStore((s) => s.baselineSeq);
  const seen = useRef(seq);
  const title = useRef<HTMLHeadingElement>(null);
  const result = useRef<HTMLHeadingElement>(null);

  // A comparison is started with a button further down and ended with one that goes away. The
  // focus moves to what is new on the screen, and the screen scrolls there with it.
  useEffect(() => {
    if (seen.current === seq) return;
    seen.current = seq;
    (result.current ?? title.current)?.focus();
  }, [seq]);

  return (
    <main className="explorer cleanup-view">
      <header className="scan-heading">
        <h1 ref={title} tabIndex={-1}>{strings.historyTitle}</h1>
        <SnapshotsMenu />
      </header>
      <div className="cleanup-content">
        {baseline && (
          <section className="cleanup-card comparison" aria-labelledby="comparison">
            <header>
              <h2 id="comparison" ref={result} tabIndex={-1}>{comparisonText(baseline, target)}</h2>
              <button type="button" className="btn" onClick={stopComparing}>{strings.snapshotStop}</button>
            </header>
            <ChangesList scanId={scanId} active first={FIRST_CHANGES} opening={opening}
              navigationError={navigationError} onOpen={onOpen} />
          </section>
        )}
        <div className="cleanup-card history-content">
          <RecentScans rail={false} detailed />
        </div>
      </div>
    </main>
  );
}
