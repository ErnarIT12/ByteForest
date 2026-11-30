import { describe, expect, it } from 'vitest';
import {
  OVERVIEW_HISTORY_LIMIT,
  DRIVE_WARN_PCT,
  clampPercent,
  drivePercent,
  formatWholePercent,
  loadChartModel,
  platterArcOffset,
  loadChartX,
  pushTimedSample,
  recordLoadSample,
  loadChartY,
  memoryPercent,
  pushHistorySample,
  sparklineGeometry,
} from './overviewModel';

describe('overviewModel percentages', () => {
  it('clamps invalid and out-of-range percentages safely', () => {
    expect(clampPercent(Number.NaN)).toBe(0);
    expect(clampPercent(Number.POSITIVE_INFINITY)).toBe(0);
    expect(clampPercent(-12)).toBe(0);
    expect(clampPercent(142)).toBe(100);
    expect(clampPercent(37.4)).toBe(37.4);
    expect(formatWholePercent(37.6)).toBe('38%');
  });

  it('computes memory and drive percentages safely', () => {
    expect(memoryPercent(0, 0)).toBe(0);
    expect(memoryPercent(8, 32)).toBe(25);
    expect(memoryPercent(40, 32)).toBe(100);

    expect(drivePercent(0, 0)).toBe(0);
    expect(drivePercent(25, 100)).toBe(75);
    expect(drivePercent(120, 100)).toBe(0);
    expect(drivePercent(-10, 100)).toBe(100);
  });
});

describe('pushHistorySample', () => {
  it('caps history to OVERVIEW_HISTORY_LIMIT and keeps the newest samples', () => {
    let history: number[] = [];
    for (let i = 1; i <= OVERVIEW_HISTORY_LIMIT + 5; i += 1) {
      history = pushHistorySample(history, i);
    }
    expect(history).toHaveLength(OVERVIEW_HISTORY_LIMIT);
    expect(history[0]).toBe(6);
    expect(history[history.length - 1]).toBe(OVERVIEW_HISTORY_LIMIT + 5);
  });
});

describe('sparklineGeometry', () => {
  it('handles empty and single-sample histories cleanly full-width without NaN', () => {
    expect(sparklineGeometry([], 300, 100)).toEqual({
      linePoints: '',
      smoothLinePath: '',
      areaPath: '',
      lastPoint: null,
    });

    const single = sparklineGeometry([50], 300, 100, 30, 10);
    expect(single.lastPoint).toEqual({ x: 300, y: 50 });
    expect(single.smoothLinePath).toBe('M 0 50 L 300 50');
    expect(single.areaPath).toBe('M 0 100 L 0 50 L 300 50 L 300 100 Z');
  });

  it('spans full width with monotonic cubic Bezier curves and respects padRight', () => {
    const pair = sparklineGeometry([0, 100], 300, 100, 30, 10);
    expect(pair.linePoints).toBe('0,90 300,10');
    expect(pair.smoothLinePath).toBe('M 0 90 C 150 90, 150 10, 300 10');
    expect(pair.areaPath).toBe('M 0 100 L 0 90 C 150 90, 150 10, 300 10 L 300 100 Z');
    expect(pair.lastPoint).toEqual({ x: 300, y: 10 });

    const inset = sparklineGeometry([25, 75], 300, 100, 30, 10, 10);
    expect(inset.lastPoint).toEqual({ x: 290, y: 30 });
  });
});

describe('loadChartModel', () => {
  const at = (t: number, v: number) => ({ t, v });

  it('anchors the newest reading at the right edge of a fixed 60s window', () => {
    const model = loadChartModel([at(1000, 0), at(31_000, 100)], [], 100, 100);
    expect(model.cpu.lastPoint).toEqual({ x: 100, y: loadChartY(100, 100) });
    expect(model.cpu.path.startsWith('M 50 ')).toBe(true);
  });

  it('keeps a fresh chart short: two nearby readings stay on the right', () => {
    const model = loadChartModel([at(58_000, 10), at(60_000, 20)], [], 600, 100);
    expect(loadChartX(58_000, 60_000, 600)).toBeCloseTo(580, 5);
    expect(model.cpu.path.startsWith('M 580 ')).toBe(true);
    expect(model.cpu.area).toBe(`${model.cpu.path} L 600 92 L 580 92 Z`);
  });

  it('uses straight segments and shares one scale between both lines', () => {
    const model = loadChartModel([at(0, 0), at(2000, 100)], [at(2000, 50)], 100, 100);
    expect(model.cpu.path).not.toContain('C');
    expect(model.mem.lastPoint?.y).toBe(loadChartY(50, 100));
  });

  it('drops readings older than the window', () => {
    const history = pushTimedSample(pushTimedSample([], 0, 5), 61_000, 6);
    expect(history).toEqual([{ t: 61_000, v: 6 }]);
  });

  it('places grid lines top to bottom at 100/75/50/25/0 percent', () => {
    const { grid, cpu } = loadChartModel([], [], 100, 100);
    expect(grid.map((g) => g.pct)).toEqual([100, 75, 50, 25, 0]);
    expect(grid[0].y).toBeLessThan(grid[4].y);
    expect(cpu.path).toBe('');
    expect(loadChartY(250, 100)).toBe(loadChartY(100, 100));
    expect(DRIVE_WARN_PCT).toBe(90);
  });
});

describe('recordLoadSample', () => {
  it('ignores the first CPU reading but keeps memory', () => {
    const first = recordLoadSample({ cpu: [], mem: [], count: 0 }, 1000, 100, 40);
    expect(first.cpu).toEqual([]);
    expect(first.mem).toEqual([{ t: 1000, v: 40 }]);
    const second = recordLoadSample(first, 3000, 12, 41);
    expect(second.cpu).toEqual([{ t: 3000, v: 12 }]);
    expect(second.count).toBe(2);
  });
});

it.each([[0, 100], [62, 38], [90, 10], [100, 0]])(
  'leaves the correct length of the normalized platter track uncovered at %i%%',
  (percent, uncovered) => expect(platterArcOffset(percent)).toBe(uncovered),
);
