import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  startDuplicates: vi.fn(),
  cancelDuplicates: vi.fn(),
  onDupesProgress: vi.fn(),
  onDupesDone: vi.fn(),
  onDupesError: vi.fn(),
}));
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), ...api }));

import type { DuplicateFilter, HashProgress } from './api';
import { listenToDupesEvents, openDupesIn, useDupesSearch } from './dupesSearch';
import { useAppStore } from './store';
import { strings } from './strings';

const filter: DuplicateFilter = { min_size: 1024, name: '', include_hidden: true };
const halfway: HashProgress = {
  phase: 'Full', files_done: 1, files_total: 2, bytes_done: 50, bytes_total: 100,
};
const search = () => useDupesSearch.getState();
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** What the back end sends about search `job_id`. */
const events = {
  progress: (job_id: number) => api.onDupesProgress.mock.lastCall![0]({ job_id, progress: halfway }),
  done: (job_id: number) =>
    api.onDupesDone.mock.lastCall![0]({ job_id, total_groups: 3, reclaimable_bytes: 900 }),
  error: (job_id: number, message: string) =>
    api.onDupesError.mock.lastCall![0]({ job_id, message }),
};
/** Starts a search and returns its number. */
const started = () => {
  void search().start(1, filter);
  return api.startDuplicates.mock.lastCall![1] as number;
};

beforeEach(async () => {
  vi.clearAllMocks();
  useDupesSearch.setState(useDupesSearch.getInitialState(), true);
  useAppStore.getState().reset();
  useAppStore.setState({ resultScanId: 1, rootId: 0, resultView: 'map' });
  api.startDuplicates.mockResolvedValue(undefined);
  api.cancelDuplicates.mockResolvedValue(undefined);
  for (const on of [api.onDupesProgress, api.onDupesDone, api.onDupesError]) {
    on.mockResolvedValue(() => {});
  }
  await listenToDupesEvents();
});

describe('the duplicate search', () => {
  it('follows only its own events', () => {
    const job = started();
    expect(search().job).toMatchObject({ id: job, progress: null, cancelling: false });
    events.progress(job - 1);
    events.done(job - 1);
    expect(search().job?.progress).toBeNull();
    events.progress(job);
    expect(search().job?.progress).toEqual(halfway);
    events.done(job);
    expect(search()).toMatchObject({ job: null, error: null, found: { groups: 3, bytes: 900 } });
    events.progress(job);
    expect(search().job).toBeNull();
  });

  it('may end before the back end has answered the start', async () => {
    const job = started();
    events.done(job);
    await settle();
    expect(search()).toMatchObject({ job: null, error: null });
  });

  it('says why it ended without a result', async () => {
    events.error(started(), 'disk gone');
    expect(search()).toMatchObject({ job: null, error: 'disk gone', found: null });

    events.error(started(), 'cancelled');
    expect(search()).toMatchObject({ job: null, error: strings.dupesInterrupted });

    const job = started();
    expect(search().error).toBeNull();
    search().cancel();
    expect(search().job?.cancelling).toBe(true);
    events.error(job, 'cancelled');
    expect(search()).toMatchObject({ job: null, error: null });
  });

  it('reports a search that could not start', async () => {
    api.startDuplicates.mockRejectedValue(new Error('A scan is running.'));
    await search().start(1, filter);
    expect(search()).toMatchObject({ job: null, error: 'A scan is running.' });
  });

  it('is cancelled only once the back end knows it', async () => {
    let begun: () => void = () => {};
    api.startDuplicates.mockImplementation(() => new Promise<void>((resolve) => { begun = resolve; }));
    const job = started();
    search().cancel();
    search().cancel();
    await settle();
    expect(api.cancelDuplicates).not.toHaveBeenCalled();
    begun();
    await settle();
    expect(api.cancelDuplicates).toHaveBeenCalledExactlyOnceWith(job);
  });

  it('ends when the question changes and leaves the next one alone', async () => {
    const first = started();
    search().change({ name: 'video' });
    expect(search()).toMatchObject({ name: 'video', job: null });
    const second = started();
    expect(second).not.toBe(first);
    events.error(first, 'cancelled');
    expect(search().job?.id).toBe(second);
    await settle();
    expect(api.cancelDuplicates).toHaveBeenCalledExactlyOnceWith(first);
  });

  it('runs one at a time and keeps the hidden files choice it was started with', () => {
    const job = started();
    void search().start(1, { ...filter, include_hidden: false });
    expect(api.startDuplicates).toHaveBeenCalledTimes(1);
    expect(search()).toMatchObject({ includeHidden: true, job: { id: job } });
  });
});

describe('openDupesIn', () => {
  it('looks into the folder, or everywhere for the scanned root', () => {
    openDupesIn({ id: 5, name: 'Downloads' });
    expect(useAppStore.getState().resultView).toBe('dupes');
    expect(search().scope).toEqual({ scanId: 1, id: 5, name: 'Downloads' });
    openDupesIn({ id: 0, name: 'C:' });
    expect(search().scope).toBeNull();
  });

  it('keeps the search that already runs in the folder', () => {
    openDupesIn({ id: 5, name: 'Downloads' });
    const job = started();
    useAppStore.setState({ resultView: 'map' });
    openDupesIn({ id: 5, name: 'Downloads' });
    expect(useAppStore.getState().resultView).toBe('dupes');
    expect(search().job?.id).toBe(job);
    openDupesIn({ id: 6, name: 'Videos' });
    expect(search().job).toBeNull();
  });
});
