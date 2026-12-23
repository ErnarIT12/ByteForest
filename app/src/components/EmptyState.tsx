import { drivePercent } from '../overviewModel';
import { PlatterRing } from './PlatterRing';
import { FolderOpen, FolderPlus, HardDrive, Icon } from './Icon';
import type { VolumeSummary } from '../api';
import { useScanName } from '../hooks/useResultName';
import { useAppStore } from '../store';
import { chooseFolderAndScan } from '../scanController';
import { formatBytes } from '../format';
import { scanTargetFor } from '../scanTargets';
import { strings } from '../strings';
import { ProgressBar } from './ProgressBar';
import { ScanButton } from './ScanButton';
import { ScanProgressText } from './ScanProgressText';
import { TreeGlyph } from './TreeGlyph';
import { FastScanButton } from './FastScanButton';

export function VolumeUsage({ drive }: { drive: VolumeSummary }) {
  const free = Math.max(0, Math.min(drive.total, drive.free));
  const used = drive.total - free;
  const percent = drivePercent(free, drive.total);
  return (
    <div className="volume-summary">
      <PlatterRing percent={percent} showUsed />
      <div className="volume-figures">
        <span>{strings.volumeAvailable}</span>
        <strong>{formatBytes(free)}</strong>
        <small>{strings.used(formatBytes(used), formatBytes(drive.total))}</small>
      </div>
    </div>
  );
}

/** The space for the bar is always there, so that the button below stays in place. */
function ScanShare() {
  const share = useAppStore((s) => s.progress?.share ?? null);
  return (
    <div className="scan-share">
      {share !== null && <ProgressBar label={strings.scanProgressLabel} value={share} />}
    </div>
  );
}

/** Centered invitation before the first result, or the first scan's progress. */
export function EmptyState() {
  const scanning = useAppStore((s) => s.scanning);
  const scanTarget = useAppStore((s) => s.scanTarget);
  const scanName = useScanName();
  const target = useAppStore((s) => s.target);
  // Windows keeps other programs from dropping anything on an elevated window.
  const canDrop = useAppStore((s) => s.isMac || s.elevated === false);
  const shownTarget = target === null ? null : scanTargetFor(target);

  const drive = useAppStore((s) => s.drives?.find((d) => (d.path ?? d.letter) === s.target));
  const heading = drive?.label || (drive?.letter && shownTarget ? strings.driveNamed(shownTarget) : shownTarget);
  return (
    <section className="empty">
      <div className="empty-card" key={scanning ? 'scanning' : 'ready'}>
        {scanning ? (
          <>
            <TreeGlyph size={100} />
            <h1 title={scanTarget ?? undefined}>{strings.scanningTitle(scanName)}</h1>
            <ScanProgressText />
            <ScanShare />
            <div className="empty-actions">
              <ScanButton />
            </div>
          </>
        ) : (
          <>
            <div className="scan-location">
              <Icon icon={drive?.total ? HardDrive : FolderOpen} />
              <h2 title={shownTarget ?? undefined}>{heading ?? strings.emptyTitle}</h2>
            </div>
            {drive && drive.total > 0 ? <VolumeUsage drive={drive} /> :
              <p>{shownTarget ? strings.emptyBody : strings.emptyChooseLocation}</p>}
            {drive?.label && shownTarget !== drive.label && <p className="location-path">{shownTarget}</p>}
            <div className="empty-actions">
              {shownTarget !== null && <ScanButton label={drive?.total ? strings.scanDrive : strings.scanFolder} />}
              <button type="button" className={shownTarget === null ? 'btn primary' : 'btn'} onClick={chooseFolderAndScan}>
                <Icon icon={FolderPlus} />{strings.chooseFolder}
              </button>
            </div>
            {canDrop && <p className="drop-hint">{strings.dropHint}</p>}
            <FastScanButton subtle />
          </>
        )}
      </div>
    </section>
  );
}
