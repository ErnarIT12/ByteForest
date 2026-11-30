import { useEffect, useState } from 'react';
import { getSystemOverview, type ProcessSort, type SystemOverview } from '../api';
import {
  memoryPercent,
  recordLoadSample,
  type TimedSample,
} from '../overviewModel';
import { useOverviewPauseHidden, useOverviewRefreshSecs } from './useSettings';

export interface SystemOverviewState {
  data: SystemOverview | null;
  cpuHistory: TimedSample[];
  memHistory: TimedSample[];
  /** Readings seen so far (the first CPU reading is dropped). */
  count: number;
  error: string | null;
}

export interface OverviewPollerOptions {
  sort: ProcessSort;
  intervalMs: number;
  pauseWhenHidden: boolean;
  fetchOverview?: (sort: ProcessSort) => Promise<SystemOverview>;
  onSample: (snapshot: SystemOverview, timestamp: number) => void;
  onError: (err: unknown) => void;
  doc?: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;
  timers?: Pick<typeof globalThis, 'setInterval' | 'clearInterval'>;
}

/**
 * Imperative polling controller used by `useSystemOverview` (and directly testable with fake timers).
 * Respects `intervalMs` and `pauseWhenHidden`, avoids overlapping requests, and guarantees zero
 * background IPC once stopped.
 */
export function startOverviewPoller({
  sort,
  intervalMs,
  pauseWhenHidden,
  fetchOverview = getSystemOverview,
  onSample,
  onError,
  doc = typeof document !== 'undefined' ? document : undefined,
  timers = typeof window !== 'undefined' ? window : globalThis,
}: OverviewPollerOptions): () => void {
  let alive = true;
  let inFlight = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  const canPollNow = () => !pauseWhenHidden || !doc || doc.visibilityState === 'visible';

  const sample = async () => {
    if (!alive || inFlight) return;
    if (!canPollNow()) return;
    inFlight = true;
    try {
      const snapshot = await fetchOverview(sort);
      if (!alive) return;
      onSample(snapshot, Date.now());
    } catch (err) {
      if (!alive) return;
      onError(err);
    } finally {
      inFlight = false;
    }
  };

  const stopPolling = () => {
    if (timer !== null) {
      timers.clearInterval(timer);
      timer = null;
    }
  };

  const startPolling = () => {
    if (!alive || timer !== null) return;
    void sample();
    timer = timers.setInterval(() => {
      void sample();
    }, intervalMs);
  };

  const onVisibilityChange = () => {
    if (canPollNow()) {
      startPolling();
    } else {
      stopPolling();
    }
  };

  if (canPollNow()) {
    startPolling();
  }
  if (doc && pauseWhenHidden) {
    doc.addEventListener('visibilitychange', onVisibilityChange);
  }

  return () => {
    alive = false;
    stopPolling();
    if (doc && pauseWhenHidden) {
      doc.removeEventListener('visibilitychange', onVisibilityChange);
    }
  };
}

let cachedState: SystemOverviewState = {
  data: null,
  cpuHistory: [],
  memHistory: [],
  count: 0,
  error: null,
};

/**
 * Polls `get_system_overview` at the configured refresh interval (`overview_refresh_secs`)
 * while mounted, pausing when hidden if `overview_pause_hidden` is enabled.
 */
export function useSystemOverview(sort: ProcessSort = 'memory'): SystemOverviewState {
  const refreshSecs = useOverviewRefreshSecs();
  const pauseWhenHidden = useOverviewPauseHidden();
  const intervalMs = refreshSecs * 1000;

  const [state, setState] = useState<SystemOverviewState>(cachedState);

  useEffect(() => {
    return startOverviewPoller({
      sort,
      intervalMs,
      pauseWhenHidden,
      onSample: (snapshot, t) => {
        const memPct = memoryPercent(snapshot.mem_used_bytes, snapshot.mem_total_bytes);
        setState((prev) => {
          const next = recordLoadSample(
            { cpu: prev.cpuHistory, mem: prev.memHistory, count: prev.count },
            t,
            snapshot.cpu_usage_pct,
            memPct,
          );
          cachedState = {
            data: snapshot,
            cpuHistory: next.cpu,
            memHistory: next.mem,
            count: next.count,
            error: null,
          };
          return cachedState;
        });
      },
      onError: (err) => {
        setState((prev) => {
          cachedState = { ...prev, error: String(err) };
          return cachedState;
        });
      },
    });
  }, [sort, intervalMs, pauseWhenHidden]);

  return state;
}
