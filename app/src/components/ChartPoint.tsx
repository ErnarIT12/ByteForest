import './chartPoint.css';

/**
 * A point of a chart, at percent of its width and height. It is no part of the drawing, which is
 * stretched to the width of the chart: WebKit would stretch the point with it.
 */
export function ChartPoint({ x, y, large }: { x: number; y: number; large?: boolean }) {
  return <i className="chart-point" style={{ left: `${x}%`, top: `${y}%` }} data-large={large || undefined} />;
}
