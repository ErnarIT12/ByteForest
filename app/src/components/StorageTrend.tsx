import { useMemo, useState, type PointerEvent } from 'react';
import type { PastScan } from '../api';
import { formatBytes } from '../format';
import { changeText } from '../historyModel';
import { formatSince, formatUnixMsFull } from '../snapshotsModel';
import { strings } from '../strings';
import { nearestPoint, trendOf, type TrendPoint } from '../trendModel';
import { ChangeText } from './ChangeText';
import './storageTrend.css';

/** Of more scans than this the dots would run into each other. */
const MAX_DOTS = 40;

const dot = ({ x, y }: TrendPoint) => `M${x} ${y}h0`;

/** What is known of the scan at `point`. It stands above the chart, where it covers none of it. */
function PointDetails({ point: { scan, change } }: { point: TrendPoint }) {
  return (
    <p className="trend-now" aria-hidden="true">
      <strong>{formatBytes(scan.bytes)}</strong>
      <span>{formatUnixMsFull(scan.finished_unix_ms)}</span>
      {change && <span><ChangeText bytes={change.bytes} /> {strings.sinceScanBefore}</span>}
    </p>
  );
}

const pointText = ({ scan, change }: TrendPoint): string => [
  formatBytes(scan.bytes),
  formatUnixMsFull(scan.finished_unix_ms),
  ...(change ? [`${changeText(change.bytes)} ${strings.sinceScanBefore}`] : []),
].join(', ');

/** The size of a location from scan to scan. The table below it has the same numbers. */
export function StorageTrend({ scans }: { scans: readonly PastScan[] }) {
  const trend = useMemo(() => trendOf(scans), [scans]);
  const [hovered, setHovered] = useState<number | null>(null);
  /** The scan that the arrow keys lead to; the newest one at first. */
  const [picked, setPicked] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  if (!trend) return null;

  const { points, ticks } = trend;
  const last = points.length - 1;
  const reached = Math.min(picked ?? last, last);
  const shown = hovered ?? (focused ? reached : null);
  const point = shown === null ? undefined : points[shown];
  const [from, to] = [points[0], points[last]].map(({ scan }) => scan.finished_unix_ms);

  const onPoint = ({ currentTarget, clientX }: PointerEvent) => {
    const { left, width } = currentTarget.getBoundingClientRect();
    setHovered(nearestPoint(points, (100 * (clientX - left)) / width));
  };

  return (
    <figure className="trend">
      <figcaption>{strings.trendTitle}</figcaption>
      {point && <PointDetails point={point} />}
      <div className="trend-sizes" aria-hidden="true">
        {ticks.map(({ label, y }) => <span key={label} style={{ top: `${y}%` }}>{label}</span>)}
      </div>
      <div className="trend-plot" onPointerDown={onPoint} onPointerMove={onPoint} onPointerLeave={() => setHovered(null)}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path className="trend-grid" d={ticks.map(({ y }) => `M0 ${y}H100`).join('')} />
          {point && <path className="trend-cross" d={`M${point.x} 0V100`} />}
          <path className="trend-line" d={`M${points.map(({ x, y }) => `${x} ${y}`).join('L')}`} />
          {points.length <= MAX_DOTS && points.map((each) => (
            <g key={each.scan.finished_unix_ms} className="trend-dot"><path d={dot(each)} /><path d={dot(each)} /></g>
          ))}
          {point && <g className="trend-dot is-shown"><path d={dot(point)} /><path d={dot(point)} /></g>}
        </svg>
        <input type="range" min={0} max={last} value={reached} aria-label={strings.trendPick}
          aria-valuetext={pointText(points[reached])}
          onChange={({ target }) => setPicked(Number(target.value))}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
      </div>
      <div className="trend-times" aria-hidden="true">
        <span>{formatSince(from, to)}</span>
        <span>{formatSince(to, from)}</span>
      </div>
    </figure>
  );
}
