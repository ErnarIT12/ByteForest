import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VolumeSummary } from './api';

const api = vi.hoisted(() => ({ listDrives: vi.fn() }));
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), ...api }));

import { drivesMayChange, refreshDrives, refreshDrivesOnReturn } from './drives';
import { useAppStore } from './store';

const drive = (free: number): VolumeSummary[] => [{ letter: 'C', label: 'System', fs: 'NTFS', total: 1000, free }];
const free = () => useAppStore.getState().drives?.[0]?.free;

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
  useAppStore.getState().reset();
  api.listDrives.mockReset().mockResolvedValue(drive(100));
});
afterEach(() => vi.useRealTimers());

describe('the list of drives', () => {
  it('is asked for again when the window is used again, but not every time', async () => {
    await refreshDrives();
    api.listDrives.mockClear().mockResolvedValue(drive(700));
    vi.advanceTimersByTime(14_000);
    refreshDrivesOnReturn();
    expect(api.listDrives).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    refreshDrivesOnReturn();
    refreshDrivesOnReturn();
    expect(api.listDrives).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(free()).toBe(700));
  });

  it('is asked for on the next return in any case when something was opened that frees space', async () => {
    await refreshDrives();
    api.listDrives.mockClear().mockResolvedValue(drive(700));
    drivesMayChange();
    refreshDrivesOnReturn();
    refreshDrivesOnReturn();
    expect(api.listDrives).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(free()).toBe(700));
  });

  it('waits for the end of a scan, which refreshes it anyway', async () => {
    await refreshDrives();
    vi.advanceTimersByTime(60_000);
    useAppStore.setState({ scanning: true });
    api.listDrives.mockClear();
    refreshDrivesOnReturn();
    expect(api.listDrives).not.toHaveBeenCalled();
  });

  it('stays as it was when asking again fails', async () => {
    api.listDrives.mockRejectedValue('no answer');
    await refreshDrives();
    // There is nothing to keep yet, so the failure is shown.
    expect(useAppStore.getState().drivesError).toBe('no answer');
    api.listDrives.mockResolvedValue(drive(100));
    await refreshDrives();
    api.listDrives.mockRejectedValue('no answer');
    await refreshDrives();
    expect(free()).toBe(100);
    expect(useAppStore.getState().drivesError).toBeNull();
  });

  it('shows the newest answer when an older one comes later', async () => {
    let answerFirst: (drives: VolumeSummary[]) => void = () => {};
    api.listDrives.mockReturnValueOnce(new Promise((resolve) => { answerFirst = resolve; }));
    const first = refreshDrives();
    api.listDrives.mockResolvedValue(drive(500));
    await refreshDrives();
    answerFirst(drive(1));
    await first;
    expect(free()).toBe(500);
  });
});
