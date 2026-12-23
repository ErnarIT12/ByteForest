import { useNow } from '../hooks/useNow';
import { rescanSnapshotTarget } from '../snapshots';
import { formatSince, formatUnixMsFull } from '../snapshotsModel';
import { useAppStore } from '../store';
import { strings } from '../strings';

/** Says the shown result is a saved snapshot (read-only) and offers a live rescan. */
export function SnapshotBanner() {
  const source = useAppStore((s) => s.resultSource);
  const scanning = useAppStore((s) => s.scanning);
  const now = useNow();
  if (source.kind !== 'snapshot') return null;
  const time = source.created_unix_ms;
  return (
    <div className="result-banner snapshot-banner" role="group" aria-label={strings.snapshotBannerLabel}>
      <span title={strings.snapshotBanner(formatUnixMsFull(time))}>{strings.snapshotBanner(formatSince(time, now))}</span>
      <button type="button" className="btn primary" disabled={scanning} onClick={rescanSnapshotTarget}>
        {strings.snapshotRescan}
      </button>
    </div>
  );
}
