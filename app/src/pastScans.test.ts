import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./api', () => ({
  listPastScans: vi.fn(),
  onSnapshotsChanged: vi.fn(),
}));

import * as api from './api';
import { usePastScans, watchPastScans } from './pastScans';

const scan = (snapshot: string): api.PastScan => ({
  target: 'C:',
  finished_unix_ms: 1000,
  bytes: 128,
  method: 'Walk',
  snapshot,
});

const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  usePastScans.setState({ list: [] });
  vi.mocked(api.listPastScans).mockReset().mockResolvedValue([]);
  vi.mocked(api.onSnapshotsChanged).mockReset().mockResolvedValue(() => {});
});

describe('watchPastScans', () => {
  it('unsubscribes on cleanup and ignores events emitted after unmount', async () => {
    const unlisten = vi.fn();
    let emit: (() => void) | undefined;
    let resolveSub: (fn: () => void) => void = () => {};
    vi.mocked(api.onSnapshotsChanged).mockImplementation((cb) => {
      emit = cb;
      return new Promise((r) => {
        resolveSub = r;
      });
    });

    const stop = watchPastScans();
    expect(api.listPastScans).toHaveBeenCalledTimes(1);

    stop();
    emit?.();
    expect(api.listPastScans).toHaveBeenCalledTimes(1);

    resolveSub(unlisten);
    await flush();
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it('drops out-of-order older listPastScans responses', async () => {
    let resolveFirst: (list: api.PastScan[]) => void = () => {};
    let resolveSecond: (list: api.PastScan[]) => void = () => {};
    vi.mocked(api.listPastScans)
      .mockReturnValueOnce(new Promise((r) => { resolveFirst = r; }))
      .mockReturnValueOnce(new Promise((r) => { resolveSecond = r; }));

    const first = usePastScans.getState().refresh();
    const second = usePastScans.getState().refresh();

    resolveSecond([scan('newer.bfsnap')]);
    await second;
    expect(usePastScans.getState().list.map((s) => s.snapshot)).toEqual(['newer.bfsnap']);

    resolveFirst([scan('older.bfsnap')]);
    await first;
    expect(usePastScans.getState().list.map((s) => s.snapshot)).toEqual(['newer.bfsnap']);
  });
});
