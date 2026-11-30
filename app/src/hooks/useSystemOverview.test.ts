import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SystemOverview } from '../api';
import { startOverviewPoller } from './useSystemOverview';

const sampleOverview: SystemOverview = {
  cpu_usage_pct: 25,
  cpu_brand: 'Test CPU',
  cpu_cores: 8,
  mem_used_bytes: 8_000_000_000,
  mem_total_bytes: 16_000_000_000,
  top_groups: [],
};

function createFakeDoc(initial: DocumentVisibilityState = 'visible') {
  let state: DocumentVisibilityState = initial;
  const listeners = new Set<() => void>();
  return {
    get visibilityState() {
      return state;
    },
    setVisibility(next: DocumentVisibilityState) {
      state = next;
      for (const fn of listeners) fn();
    },
    addEventListener(type: string, fn: EventListenerOrEventListenerObject) {
      if (type === 'visibilitychange' && typeof fn === 'function') listeners.add(fn as () => void);
    },
    removeEventListener(type: string, fn: EventListenerOrEventListenerObject) {
      if (type === 'visibilitychange' && typeof fn === 'function') listeners.delete(fn as () => void);
    },
    listenerCount: () => listeners.size,
  };
}

describe('startOverviewPoller interval and visibility wiring', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([1000, 2000, 5000])('polls on the configured %d ms interval and stops cleanly on cleanup', async (intervalMs) => {
    const fetchOverview = vi.fn().mockResolvedValue(sampleOverview);
    const onSample = vi.fn();
    const doc = createFakeDoc('visible');

    const stop = startOverviewPoller({
      sort: 'memory',
      intervalMs,
      pauseWhenHidden: true,
      fetchOverview,
      onSample,
      onError: vi.fn(),
      doc,
      timers: globalThis,
    });

    // Immediate initial sample on mount.
    await Promise.resolve();
    expect(fetchOverview).toHaveBeenCalledTimes(1);
    expect(onSample).toHaveBeenCalledTimes(1);

    // Just before one interval elapses: no second poll yet.
    await vi.advanceTimersByTimeAsync(intervalMs - 1);
    expect(fetchOverview).toHaveBeenCalledTimes(1);

    // Crossing the interval triggers the second poll.
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchOverview).toHaveBeenCalledTimes(2);

    // Two more intervals -> 4 total.
    await vi.advanceTimersByTimeAsync(intervalMs * 2);
    expect(fetchOverview).toHaveBeenCalledTimes(4);

    // Unmount cleanup stops all timers and detaches listeners.
    stop();
    expect(doc.listenerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(intervalMs * 5);
    expect(fetchOverview).toHaveBeenCalledTimes(4);
  });

  it('pauses when hidden and resumes on visibilitychange when pauseWhenHidden is true', async () => {
    const fetchOverview = vi.fn().mockResolvedValue(sampleOverview);
    const doc = createFakeDoc('hidden');

    const stop = startOverviewPoller({
      sort: 'cpu',
      intervalMs: 1000,
      pauseWhenHidden: true,
      fetchOverview,
      onSample: vi.fn(),
      onError: vi.fn(),
      doc,
      timers: globalThis,
    });

    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchOverview).toHaveBeenCalledTimes(0);

    doc.setVisibility('visible');
    await Promise.resolve();
    expect(fetchOverview).toHaveBeenCalledTimes(1);
    expect(fetchOverview).toHaveBeenLastCalledWith('cpu');

    await vi.advanceTimersByTimeAsync(2000);
    expect(fetchOverview).toHaveBeenCalledTimes(3);

    doc.setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchOverview).toHaveBeenCalledTimes(3);

    stop();
  });

  it('keeps polling while hidden when pauseWhenHidden is false', async () => {
    const fetchOverview = vi.fn().mockResolvedValue(sampleOverview);
    const doc = createFakeDoc('hidden');

    const stop = startOverviewPoller({
      sort: 'memory',
      intervalMs: 2000,
      pauseWhenHidden: false,
      fetchOverview,
      onSample: vi.fn(),
      onError: vi.fn(),
      doc,
      timers: globalThis,
    });

    await Promise.resolve();
    expect(fetchOverview).toHaveBeenCalledTimes(1);
    expect(doc.listenerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(4000);
    expect(fetchOverview).toHaveBeenCalledTimes(3);

    stop();
  });
});
