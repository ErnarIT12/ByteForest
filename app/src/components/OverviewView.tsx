import { useProcessSort } from '../hooks/useProcessSort';
import { useSystemOverview } from '../hooks/useSystemOverview';
import { memoryPercent } from '../overviewModel';
import { strings } from '../strings';
import { OverviewProcessesCard } from './OverviewProcessesCard';
import { OverviewResourcesCard } from './OverviewResourcesCard';
import { OverviewLoadChart } from './OverviewLoadChart';

/** Lightweight live system dashboard: resources strip, main load chart, and top processes. */
export function OverviewView() {
  const sort = useProcessSort();
  const { data, cpuHistory, memHistory, error } = useSystemOverview(sort);
  const memPct = data ? memoryPercent(data.mem_used_bytes, data.mem_total_bytes) : null;

  return (
    <main className="overview" aria-label={strings.overviewTitle}>
      {error && (
        <p className="overview-error" role="alert">
          {strings.overviewError}: {error}
        </p>
      )}

      <div className="overview-scroll">
        <div className="overview-grid">
          <OverviewResourcesCard data={data} />

          <OverviewLoadChart
            cpuHistory={cpuHistory}
            memHistory={memHistory}
            cpuPct={data ? data.cpu_usage_pct : null}
            memPct={memPct}
          />

          <OverviewProcessesCard
            groups={data?.top_groups ?? []}
          />
        </div>
      </div>
    </main>
  );
}
