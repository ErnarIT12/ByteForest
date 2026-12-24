import { formatBytes, formatInt, formatSeconds } from '../format';
import { canOfferFastScan, driveLetterOf } from '../elevation';
import { useScanName } from '../hooks/useResultName';
import { requestElevation } from '../scanController';
import { statusBadge } from '../statusBadge';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { DupesStatus } from './DupesStatus';
import { Icon, ShieldCheck } from './Icon';

/** What the shown scan holds, or how far a running one is, the use of its drive and the elevation badge. */
export function StatusBar() {
  const scanning = useAppStore((s) => s.scanning);
  return (
    <footer className="statusbar">
      <span className="status-summary">{scanning ? <RunningScan /> : <ShownScan />}</span>
      <DriveUsage />
      <span className="status-spacer" />
      <DupesStatus />
      <ElevationBadge />
    </footer>
  );
}

/** What is being scanned, and what was found so far. The clock and the way to stop it are above. */
function RunningScan() {
  const name = useScanName();
  const files = useAppStore((s) => s.progress?.files ?? 0);
  const bytes = useAppStore((s) => s.progress?.bytes ?? 0);
  return (
    <>
      {strings.scanningTitle(name)}
      {/* Of a file table that is read, only the size of the table is known. */}
      {files > 0 && ` · ${strings.filesSoFar(files)} · ${formatBytes(bytes)}`}
    </>
  );
}

function ShownScan() {
  const stats = useAppStore((s) => s.stats);
  const excluded = useAppStore((s) => s.excluded);
  const isSnapshot = useAppStore((s) => s.resultSource.kind === 'snapshot');
  if (!stats) return strings.ready;
  if (isSnapshot) return strings.statusSnapshot(stats.files, stats.dirs);
  const issues = stats.errors + stats.skipped_records;
  return (
    <>
      {strings.statusSummary(stats.files, stats.dirs, formatSeconds(stats.elapsed_ms), stats.method === 'Mft')}
      {excluded && (
        <span className="status-excluded" title={strings.excludedHint}>
          {' · '}
          {strings.excludedSummary(excluded.items, formatBytes(excluded.bytes))}
        </span>
      )}
      {issues > 0 && (
        <span className="status-issues" title={strings.scanIssuesHint}>
          {' · '}
          {strings.scanIssues(formatInt(issues))}
        </span>
      )}
    </>
  );
}

/** How full the drive of the shown result is. */
function DriveUsage() {
  const isMac = useAppStore((s) => s.isMac);
  const drives = useAppStore((s) => s.drives);
  const resultTarget = useAppStore((s) => s.resultTarget);
  const letter = resultTarget === null ? null : driveLetterOf(resultTarget);
  const drive = drives?.find((d) => (isMac ? d.path === resultTarget : d.letter?.toUpperCase() === letter));
  if (!drive || drive.total <= 0) return null;
  const used = Math.max(0, drive.total - drive.free);
  return (
    <span className="status-usage">
      <span className="usage-bar" aria-hidden="true">
        <span className="usage-fill" style={{ width: `${(100 * used) / drive.total}%` }} />
      </span>
      {strings.used(formatBytes(used), formatBytes(drive.total))}
    </span>
  );
}

/** Whether scans run with administrator rights, and the way to them. */
function ElevationBadge() {
  const elevated = useAppStore((s) => s.elevated);
  const isMac = useAppStore((s) => s.isMac);
  const stats = useAppStore((s) => s.stats);
  const drives = useAppStore((s) => s.drives);
  const target = useAppStore((s) => s.target);
  const elevating = useAppStore((s) => s.elevating);
  const scanning = useAppStore((s) => s.scanning);
  const isSnapshot = useAppStore((s) => s.resultSource.kind === 'snapshot');
  if (elevated === null || isMac || isSnapshot) return null;
  const { admin, label, title } = statusBadge(elevated, stats);
  if (!elevated && target !== null && canOfferFastScan(false, target, drives ?? [])) {
    return (
      <button type="button" className="badge badge-action" title={strings.badgeRestartHint}
        disabled={elevating || scanning} onClick={() => void requestElevation(`${target}:`)}>
        {label}
      </button>
    );
  }
  return (
    <span className={`badge${admin ? ' admin' : ''}`} title={title}>
      {admin && <Icon icon={ShieldCheck} />}
      {label}
    </span>
  );
}
