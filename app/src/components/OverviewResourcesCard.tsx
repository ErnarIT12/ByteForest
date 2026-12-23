import type { SystemOverview, VolumeSummary } from '../api';
import { formatBytes } from '../format';
import { useDrivesRetry } from '../hooks/useDrivesRetry';
import { drivePercent, formatWholePercent, memoryPercent } from '../overviewModel';
import { runScan } from '../scanController';
import { driveName, scanTargetFor } from '../scanTargets';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { DrivesRetryTile } from './DrivesRetry';
import { PlatterRing } from './PlatterRing';

const driveValue = (drive: VolumeSummary) => drive.path ?? drive.letter ?? '';

/** "16 GB", for a size that hardly ever has a fraction. */
const formatTotal = (bytes: number) => formatBytes(bytes).replace('.0 ', ' ');

/** How full a drive is, and the way to what fills it. */
export function DriveTile({ drive, busy, onScan }: { drive: VolumeSummary; busy: boolean; onScan(): void }) {
  const name = driveName(drive);
  return (
    <div className="resource-drive">
      <PlatterRing percent={drivePercent(drive.free, drive.total)} />
      <div className="resource-meta">
        <strong>{name}</strong>
        <span>{strings.overviewDriveFree(formatBytes(drive.free), formatTotal(drive.total))}</span>
      </div>
      <button type="button" className="btn" disabled={busy} aria-label={strings.overviewScanDrive(name)}
        onClick={onScan}>
        {strings.scan}
      </button>
    </div>
  );
}

/** Processor, memory and every drive in one strip. */
export function OverviewResourcesCard({ data }: { data: SystemOverview | null }) {
  const drives = useAppStore((s) => s.drives);
  const scanning = useAppStore((s) => s.scanning);
  const drivesRetry = useDrivesRetry();
  const memPct = data ? memoryPercent(data.mem_used_bytes, data.mem_total_bytes) : 0;

  const scanDrive = (drive: VolumeSummary) => {
    const value = driveValue(drive);
    if (!value) return;
    useAppStore.getState().setTarget(value);
    void runScan(scanTargetFor(value));
  };

  return (
    <section className="overview-card overview-resources" aria-label={strings.overviewResources}>
      <div className="resource-strip">
        <div className="resource-stat">
          <span>{strings.overviewCpu}</span>
          <strong>{data ? formatWholePercent(data.cpu_usage_pct) : '—'}</strong>
          <small title={data?.cpu_brand}>
            {data ? strings.overviewCpuCores(data.cpu_cores) : strings.overviewSampling}
            {data?.cpu_brand && <span className="cpu-model"> · {data.cpu_brand}</span>}
          </small>
        </div>
        <div className="resource-stat">
          <span>{strings.overviewMemory}</span>
          <strong>{data ? formatBytes(data.mem_used_bytes) : '—'}</strong>
          <small>
            {data ? strings.overviewMemoryOf(formatWholePercent(memPct), formatTotal(data.mem_total_bytes))
              : strings.overviewSampling}
          </small>
        </div>
        {drivesRetry.problem !== null && <DrivesRetryTile {...drivesRetry} />}
        {(drives ?? []).filter((drive) => drive.total > 0).map((drive) => (
          <div key={driveValue(drive)} className="resource-cell">
            <DriveTile drive={drive} busy={scanning} onScan={() => scanDrive(drive)} />
          </div>
        ))}
      </div>
    </section>
  );
}
