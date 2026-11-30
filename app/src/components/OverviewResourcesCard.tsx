import type { SystemOverview, VolumeSummary } from '../api';
import { formatBytes, formatInt } from '../format';
import { drivePercent, formatWholePercent, memoryPercent } from '../overviewModel';
import { runScan } from '../scanController';
import { folderLabel, scanTargetFor } from '../scanTargets';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { PlatterRing } from './PlatterRing';

function driveTitle(drive: VolumeSummary): string {
  if (drive.path) return drive.label || folderLabel(drive.path);
  return [drive.letter ? `${drive.letter}:` : '', drive.label].filter(Boolean).join(' ');
}

function driveValue(drive: VolumeSummary): string {
  return drive.path ?? drive.letter ?? '';
}

export function OverviewResourcesCard({ data }: { data: SystemOverview | null }) {
  const drives = useAppStore((s) => s.drives);
  const scanning = useAppStore((s) => s.scanning);

  const cpuPct = data?.cpu_usage_pct ?? 0;
  const memPct = data ? memoryPercent(data.mem_used_bytes, data.mem_total_bytes) : 0;
  const storageDrives = (drives ?? []).filter((d) => d.total > 0);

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
          <strong>{data ? formatWholePercent(cpuPct) : '—'}</strong>
          <small title={data?.cpu_brand}>
            {data ? strings.overviewCpuCores(formatInt(data.cpu_cores)) : strings.overviewSampling}
            {data?.cpu_brand && <span className="cpu-model"> · {data.cpu_brand}</span>}
          </small>
        </div>
        <div className="resource-stat">
          <span>{strings.overviewMemory}</span>
          <strong>{data ? formatBytes(data.mem_used_bytes) : '—'}
            {data && <small> of {formatBytes(data.mem_total_bytes).replace('.0 ', ' ')}</small>}
          </strong>
          <small>{data ? `${formatWholePercent(memPct)} used` : strings.overviewSampling}</small>
        </div>
        {storageDrives.map((drive) => {
          const name = driveTitle(drive);
          const capacity = strings.overviewDriveFree(formatBytes(drive.free), formatBytes(drive.total).replace('.0 ', ' '));
          const pct = drivePercent(drive.free, drive.total);
          return (
            <button
              key={driveValue(drive)}
              type="button"
              className="resource-drive"
              disabled={scanning}
              aria-label={`${strings.overviewScanDrive(name)}, ${formatWholePercent(pct)} used`}
              title={`${strings.overviewScanDrive(name)} (${capacity})`}
              onClick={() => scanDrive(drive)}
            >
              <PlatterRing percent={pct} />
              <div className="resource-meta">
                <strong>{name}</strong>
                <span>{capacity}</span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
