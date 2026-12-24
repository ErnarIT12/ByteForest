import { useId, useMemo } from 'react';
import type { PastScan } from '../api';
import { formatBytes } from '../format';
import { areMixed, totalChange, type Growth } from '../historyModel';
import { locationScanned } from '../locations';
import { runScan } from '../scanController';
import { locationOf } from '../scanTargets';
import { formatRelativeTime, formatSince, formatUnixMsFull } from '../snapshotsModel';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { ChangeText } from './ChangeText';
import { Chevron } from './Chevron';
import { FileName, PathText } from './FileName';
import { Icon } from './Icon';
import { PastScansTable } from './PastScansTable';
import { StorageTrend } from './StorageTrend';
import './pastScans.css';

function TotalChange({ growth: { since, bytes }, now }: { growth: Growth; now: number }) {
  return (
    <span title={formatUnixMsFull(since.finished_unix_ms)}>
      <ChangeText bytes={bytes} /> {strings.sinceWhen(formatSince(since.finished_unix_ms, now))}
    </span>
  );
}

function scanAgain(target: string): void {
  useAppStore.getState().setTarget(locationOf(target));
  void runScan(target);
}

/** One location: how large it is, how that changed and, when open, every scan of it. */
export function PastScansCard({ target, scans, now, open, onToggle }: {
  target: string;
  /** Newest first. */
  scans: readonly PastScan[];
  now: number;
  open: boolean;
  onToggle: () => void;
}) {
  const title = useId();
  const body = useId();
  const drives = useAppStore((s) => s.drives);
  const userFolders = useAppStore((s) => s.userFolders);
  const scanning = useAppStore((s) => s.scanning);
  const { name, icon, isFolder } = useMemo(
    () => locationScanned(target, drives ?? [], userFolders),
    [target, drives, userFolders],
  );
  const { bytes, finished_unix_ms: time } = scans[0];
  const growth = totalChange(scans);
  const mixed = areMixed(scans);
  return (
    <section className="cleanup-card past-scans" aria-labelledby={title}>
      <header>
        <h2 id={title}>
          <button type="button" className="past-scans-head" aria-expanded={open}
            aria-controls={open ? body : undefined} title={target} onClick={onToggle}>
            <Chevron open={open} />
            <Icon icon={icon} />
            <span className="past-scans-name"><FileName text={name} /></span>
            {isFolder && <PathText path={target} />}
          </button>
        </h2>
        {/* Not `disabled`, which would take the focus away from the button that was pressed. */}
        <button type="button" className="btn" aria-disabled={scanning} title={scanning ? strings.scanRunning : undefined}
          aria-label={strings.scanAgainAria(name)} onClick={() => !scanning && scanAgain(target)}>
          {strings.scanAgain}
        </button>
        <p>
          <strong>{bytes === null ? '—' : formatBytes(bytes)}</strong>
          <span title={formatUnixMsFull(time)}>{formatRelativeTime(time, now)}</span>
          {growth && <TotalChange growth={growth} now={now} />}
        </p>
      </header>
      {open && (
        <div id={body}>
          {mixed && <p className="past-scans-note">{strings.scansMixed}</p>}
          <StorageTrend scans={scans} />
          <PastScansTable name={name} scans={scans} mixed={mixed} />
        </div>
      )}
    </section>
  );
}
