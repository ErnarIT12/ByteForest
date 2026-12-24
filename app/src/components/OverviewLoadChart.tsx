import {
  formatWholePercent,
  loadChartModel,
  LOAD_CHART_H,
  LOAD_CHART_W,
  type TimedSample,
} from '../overviewModel';
import { strings } from '../strings';
import { ChartPoint } from './ChartPoint';

const Y_LABELS = [100, 50, 0];

/** One wide Load chart: CPU in the accent, memory in a neutral step, with a live legend. */
export function OverviewLoadChart({
  cpuHistory,
  memHistory,
  cpuPct,
  memPct,
}: {
  cpuHistory: readonly TimedSample[];
  memHistory: readonly TimedSample[];
  cpuPct: number | null;
  memPct: number | null;
}) {
  const model = loadChartModel(cpuHistory, memHistory);
  const now = model.cpu.lastPoint;
  const topPct = (y: number) => `${(100 * y) / LOAD_CHART_H}%`;

  return (
    <section className="overview-card load-chart" aria-label={strings.overviewLoad}>
      <header className="load-chart-head">
        <h2>{strings.overviewLoad}</h2>
        <ul className="load-legend">
          <li className="series-cpu">
            <i aria-hidden="true" />
            {strings.overviewCpu}
            <strong>{cpuPct === null ? '—' : formatWholePercent(cpuPct)}</strong>
          </li>
          <li className="series-mem">
            <i aria-hidden="true" />
            {strings.overviewMemory}
            <strong>{memPct === null ? '—' : formatWholePercent(memPct)}</strong>
          </li>
        </ul>
      </header>

      <div className="load-chart-body" aria-hidden="true">
        <div className="load-axis-y">
          {model.grid
            .filter((g) => Y_LABELS.includes(g.pct))
            .map((g) => (
              <span key={g.pct} style={{ top: topPct(g.y) }}>
                {g.pct}%
              </span>
            ))}
        </div>
        <div className="load-plot">
          <svg viewBox={`0 0 ${LOAD_CHART_W} ${LOAD_CHART_H}`} preserveAspectRatio="none">
            <g className="load-grid">
              {model.grid.map((g) => (
                <line
                  key={g.pct}
                  x1="0"
                  x2={LOAD_CHART_W}
                  y1={g.y}
                  y2={g.y}
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </g>
            {model.cpu.area && <path className="load-area" d={model.cpu.area} />}
            {model.mem.path && (
              <path
                className="load-line series-mem"
                d={model.mem.path}
                vectorEffect="non-scaling-stroke"
              />
            )}
            {model.cpu.path && (
              <path
                className="load-line series-cpu"
                d={model.cpu.path}
                vectorEffect="non-scaling-stroke"
              />
            )}
          </svg>
          {now && <ChartPoint x={(100 * now.x) / LOAD_CHART_W} y={(100 * now.y) / LOAD_CHART_H} />}
        </div>
        <div className="load-axis-x">
          <span>{strings.overviewHistoryStart}</span>
          <span>{strings.overviewHistoryNow}</span>
        </div>
      </div>
    </section>
  );
}
