import { beforeEach, describe, expect, it } from 'vitest';
import type { NodeView, OpenedSnapshot, ScanDone } from './api';
import { acceptEvent, useAppStore, type AppStore } from './store';

const node = (id: number, name: string): NodeView => ({
  id,
  name,
  size: 100,
  alloc: 100,
  files: 1,
  dirs: 0,
  is_dir: true,
  has_children: true,
  mtime: 0,
  percent_of_parent: 0,
});

const done = (scanId: number): ScanDone => ({
  scan_id: scanId,
  finished_unix_ms: 1_700_000_000_000,
  root: node(0, 'C:'),
  stats: {
    files: 1,
    dirs: 1,
    bytes: 100,
    elapsed_ms: 10,
    method: 'Mft',
    fallback_reason: null,
    skipped_records: 0,
    errors: 0,
  },
});

/** Runs a full scan (start, id resolved, done) so the store has a root. */
function scanned() {
  const s = useAppStore.getState();
  s.beginScan('C');
  s.scanResolved(1);
  useAppStore.getState().handleDone(done(1));
}

describe('store navigation', () => {
  beforeEach(() => useAppStore.getState().reset());

  it('goUp at the root changes nothing', () => {
    scanned();
    useAppStore.getState().select(5);
    const before = useAppStore.getState();
    before.goUp();
    const after = useAppStore.getState();
    expect(after.focusId).toBe(0);
    expect(after.selectedId).toBe(5);
    expect(after.focusPath).toEqual(before.focusPath);
  });

  it('setFocus sets focusId and clears the selection', () => {
    scanned();
    useAppStore.getState().select(7);
    useAppStore.getState().setFocus(3, [
      { id: 0, name: 'C:' },
      { id: 3, name: 'Users' },
    ]);
    const s = useAppStore.getState();
    expect(s.focusId).toBe(3);
    expect(s.selectedId).toBeNull();
    expect(s.focusPath.map((c) => c.id)).toEqual([0, 3]);
  });

  it('goUp returns to the parent and selects the folder it left', () => {
    scanned();
    useAppStore.getState().setFocus(3, [
      { id: 0, name: 'C:' },
      { id: 3, name: 'Users' },
    ]);
    useAppStore.getState().goUp();
    const s = useAppStore.getState();
    expect(s.focusId).toBe(0);
    expect(s.selectedId).toBe(3);
  });

  it('a done event that arrives before startScan resolves is kept', () => {
    const s = useAppStore.getState();
    s.beginScan('C');
    useAppStore.getState().handleDone(done(1));
    useAppStore.getState().scanResolved(1);
    const after = useAppStore.getState();
    expect(after.scanning).toBe(false);
    expect(after.rootId).toBe(0);
  });

  it('ignores the superseded scan while the new one is pending', () => {
    scanned();
    useAppStore.getState().beginScan('C');
    // Starting scan 2 cancels scan 1, which reports "cancelled" before startScan resolves.
    useAppStore.getState().handleError({ scan_id: 1, cause: 'cancelled', message: 'cancelled' });
    expect(useAppStore.getState().scanning).toBe(true);
    useAppStore.getState().handleProgress({ scan_id: 2, files: 5, dirs: 1, bytes: 9, phase: 'Parsing', share: null });
    expect(useAppStore.getState().progress?.files).toBe(5);
    useAppStore.getState().scanResolved(2);
    useAppStore.getState().handleDone(done(2));
    expect(useAppStore.getState().scanning).toBe(false);
    expect(useAppStore.getState().generation).toBe(2);
  });

  it('a cancelled scan returns to idle without an error', () => {
    useAppStore.getState().beginScan('C');
    useAppStore.getState().scanResolved(1);
    useAppStore.getState().handleError({ scan_id: 1, cause: 'cancelled', message: 'cancelled' });
    const s = useAppStore.getState();
    expect(s.scanning).toBe(false);
    expect(s.problem).toBeNull();
    expect(s.lastOutcome).toBe('cancelled');
  });

  it('points at the shown location again when a scan of another one ends early', () => {
    const { beginScan, scanResolved, handleDone, handleError, scanFailedToStart, setTarget } =
      useAppStore.getState();
    beginScan('C:');
    scanResolved(1);
    handleDone(done(1));
    setTarget('D');
    beginScan('D:');
    scanResolved(2);
    handleError({ scan_id: 2, cause: 'cancelled', message: 'cancelled' });
    expect(useAppStore.getState().target).toBe('C');
    setTarget('D');
    beginScan('D:');
    scanFailedToStart('not ready');
    expect(useAppStore.getState().target).toBe('C');
  });

  it('keeps the chosen location while no result is on screen', () => {
    const { beginScan, scanResolved, handleError, setTarget } = useAppStore.getState();
    setTarget('D');
    beginScan('D:');
    scanResolved(1);
    handleError({ scan_id: 1, cause: 'cancelled', message: 'cancelled' });
    expect(useAppStore.getState().target).toBe('D');
  });
});

describe('acceptEvent', () => {
  it('accepts a newer id while startScan is pending', () => {
    expect(acceptEvent({ pending: true, current: 1, lastKnown: 1 }, 2)).toBe(true);
  });

  it('accepts only the exact id once resolved', () => {
    const gate = { pending: false, current: 3, lastKnown: 3 };
    expect(acceptEvent(gate, 3)).toBe(true);
    expect(acceptEvent(gate, 4)).toBe(false);
  });

  it('rejects an older id', () => {
    expect(acceptEvent({ pending: true, current: 2, lastKnown: 2 }, 1)).toBe(false);
    expect(acceptEvent({ pending: false, current: 2, lastKnown: 2 }, 1)).toBe(false);
    expect(acceptEvent({ pending: false, current: null, lastKnown: 0 }, 1)).toBe(false);
  });
});

describe('scan target', () => {
  beforeEach(() => useAppStore.getState().reset());

  it('keeps the exact scanned target with the result', () => {
    const s = useAppStore.getState();
    s.beginScan('C:\\Users\\me');
    s.scanResolved(1);
    useAppStore.getState().handleDone(done(1));
    expect(useAppStore.getState().resultTarget).toBe('C:\\Users\\me');
  });

  it('says which location could not be scanned, and what helps', () => {
    const s = useAppStore.getState();
    s.setElevated(false);
    s.reportProblem('Could not close', new Error('spawn failed'));
    expect(useAppStore.getState().problem).toEqual({ title: 'Could not close', text: 'Spawn failed.' });
    s.beginScan('C:\\Users\\me\\Private');
    expect(useAppStore.getState().problem).toBeNull();
    s.scanResolved(1);
    s.handleError({ scan_id: 1, cause: 'denied', message: 'access denied' });
    expect(useAppStore.getState().problem).toMatchObject({
      title: 'Could not scan Private', restart: 'C:\\Users\\me\\Private',
    });
    s.beginScan('D:');
    s.scanFailedToStart({ cause: 'missing', message: 'os error 3' });
    expect(useAppStore.getState().problem?.title).toBe('Could not scan D:');
    s.dismissProblem();
    expect(useAppStore.getState().problem).toBeNull();
  });
});

describe('a scan that runs while another one is asked for', () => {
  const store = () => useAppStore.getState();
  const progress = (scan_id: number, files: number) =>
    ({ scan_id, files, dirs: 1, bytes: 9, phase: 'Walking', share: null }) as const;
  /** C: runs as scan 1 and has come across five files, when D: is asked for. */
  beforeEach(() => {
    store().reset();
    store().setTarget('C');
    store().beginScan('C:');
    store().scanResolved(1);
    store().handleProgress(progress(1, 5));
    store().setTarget('D');
    store().beginScan('D:');
  });

  it('goes on under its own name if that one cannot start', () => {
    const { scanStartedAt } = store();
    store().scanFailedToStart({ cause: 'missing', message: 'os error 3' });
    expect(store()).toMatchObject({ scanning: true, scanTarget: 'C:', target: 'C', progress: { files: 5 } });
    expect(store().scanStartedAt).toBeLessThanOrEqual(scanStartedAt!);
    expect(store().problem?.title).toBe('Could not scan D:');
    store().handleProgress(progress(1, 6));
    expect(store().progress?.files).toBe(6);
    store().handleDone(done(1));
    expect(store()).toMatchObject({ scanning: false, resultTarget: 'C:', target: 'C' });
    expect(store().recentScans.map(({ target }) => target)).toEqual(['C:']);
  });

  it('goes on as well when a third one was asked for in between', () => {
    store().beginScan('E:');
    store().scanFailedToStart('not ready');
    expect(store()).toMatchObject({ scanning: true, scanTarget: 'C:' });
  });

  it('is over once that one has started', () => {
    store().scanResolved(2);
    store().handleError({ scan_id: 2, cause: 'cancelled', message: 'cancelled' });
    expect(store()).toMatchObject({ scanning: false, lastOutcome: 'cancelled' });
    store().beginScan('E:');
    store().scanFailedToStart('not ready');
    expect(store().scanning).toBe(false);
  });

  it('shows what it found if it ends before that one has started', () => {
    store().handleDone(done(1));
    expect(store()).toMatchObject({ resultTarget: 'C:', resultScanId: 1, scanning: true, scanTarget: 'D:', target: 'D' });
    store().scanResolved(2);
    expect(store()).toMatchObject({ scanning: true, scanTarget: 'D:' });
    store().handleDone(done(2));
    expect(store()).toMatchObject({ scanning: false, resultTarget: 'D:', resultScanId: 2 });
    expect(store().recentScans.map(({ target }) => target)).toEqual(['D:', 'C:']);
  });

  it('is not waited for when it has ended and that one cannot start', () => {
    store().handleError({ scan_id: 1, cause: 'cancelled', message: 'cancelled' });
    expect(store().scanning).toBe(true);
    store().scanFailedToStart('not ready');
    expect(store().scanning).toBe(false);
  });

  it('does not come back either when that one has failed before its number is known', () => {
    store().handleError({ scan_id: 2, cause: 'denied', message: 'access denied' });
    store().beginScan('E:');
    store().scanFailedToStart('not ready');
    expect(store().scanning).toBe(false);
  });

  it('is the one that started last, although a newer one was asked for by then', () => {
    store().beginScan('E:');
    store().noteScanId(2, 'D:');
    store().scanFailedToStart('not ready');
    expect(store()).toMatchObject({ scanning: true, scanTarget: 'D:', target: 'D', progress: null });
    store().handleDone(done(2));
    expect(store()).toMatchObject({ scanning: false, resultTarget: 'D:' });
  });

  it('does not come back when its number becomes known late', () => {
    store().beginScan('E:');
    store().scanResolved(3);
    store().noteScanId(2, 'D:');
    store().handleDone(done(3));
    expect(store()).toMatchObject({ scanning: false, resultTarget: 'E:' });
  });
});

describe('the view after a scan', () => {
  beforeEach(() => useAppStore.getState().reset());

  /** Scans "C" (shown afterwards), goes to `view` and scans `target`. */
  const viewAfter = (view: AppStore['resultView'], target: string) => {
    scanned();
    useAppStore.setState({ resultView: view });
    useAppStore.getState().beginScan(target);
    useAppStore.getState().scanResolved(2);
    useAppStore.getState().handleDone(done(2));
    const after = useAppStore.getState().resultView;
    useAppStore.getState().reset();
    return after;
  };

  it('stays where the user works when the same location is scanned again', () => {
    for (const view of ['map', 'files', 'dupes', 'history', 'cleanup'] as const) {
      expect(viewAfter(view, 'C')).toBe(view);
    }
  });

  it('opens the map for another location, and always from Overview', () => {
    for (const view of ['map', 'files', 'dupes', 'cleanup', 'overview', 'history'] as const) {
      expect(viewAfter(view, 'D')).toBe('map');
    }
    expect(viewAfter('overview', 'C')).toBe('map');
  });

  it('leaves Settings for a scan started there, but never when one finishes', () => {
    scanned();
    useAppStore.setState({ resultView: 'settings' });
    useAppStore.getState().beginScan('C');
    expect(useAppStore.getState().resultView).toBe('map');
    useAppStore.setState({ resultView: 'settings' });
    useAppStore.getState().scanResolved(2);
    useAppStore.getState().handleDone(done(2));
    expect(useAppStore.getState().resultView).toBe('settings');
  });

  it('shows the first scan on the map, from wherever it is started', () => {
    for (const view of ['overview', 'history', 'settings'] as const) {
      useAppStore.setState({ resultView: view });
      useAppStore.getState().beginScan('C');
      expect(useAppStore.getState().resultView).toBe('map');
      useAppStore.getState().reset();
    }
  });

  it('does not call back whoever went to another view while it ran', () => {
    for (const view of ['overview', 'history'] as const) {
      for (const target of ['C', 'D']) {
        scanned();
        useAppStore.setState({ resultView: 'map' });
        useAppStore.getState().beginScan(target);
        useAppStore.getState().scanResolved(2);
        useAppStore.setState({ resultView: view });
        useAppStore.getState().handleDone(done(2));
        expect(useAppStore.getState().resultView).toBe(view);
        useAppStore.getState().reset();
      }
    }
  });

  it('selects the location of the new result', () => {
    scanned();
    useAppStore.getState().beginScan('D:');
    useAppStore.getState().scanResolved(2);
    useAppStore.getState().setTarget('C');
    useAppStore.getState().handleDone(done(2));
    expect(useAppStore.getState().target).toBe('D');
  });
});

describe('store applyRemoval', () => {
  beforeEach(() => useAppStore.getState().reset());

  it('subtracts the totals, selects the neighbour and asks views to refresh', () => {
    scanned();
    useAppStore.getState().select(5);
    const before = useAppStore.getState();
    before.applyRemoval(5, { bytes: 40, files: 1, dirs: 0, parent: 3, next: 8 }, true);
    const s = useAppStore.getState();
    expect(s.root).toMatchObject({ size: 60, files: 0, dirs: 0 });
    expect(s.stats).toMatchObject({ bytes: 60, files: 0 });
    expect(s.selectedId).toBe(8);
    expect(s.generation).toBe(before.generation + 1);
    expect(s.invalidation).toEqual({ seq: 1, nodeId: 5, parentId: 3 });
  });

  it('selects nothing after the last item of a folder, never the folder itself', () => {
    scanned();
    useAppStore.getState().select(5);
    useAppStore.getState().applyRemoval(5, { bytes: 1, files: 1, dirs: 0, parent: 3, next: null }, true);
    expect(useAppStore.getState().selectedId).toBeNull();
  });

  it('leaves another selection alone, unless that went along', () => {
    for (const [selected, gone] of [[6, 6], [null, null]] as const) {
      scanned();
      useAppStore.getState().select(selected);
      useAppStore.getState().applyRemoval(5, { bytes: 1, files: 1, dirs: 0, parent: 3, next: 8 }, false);
      expect(useAppStore.getState().selectedId).toBe(gone);
    }
    useAppStore.getState().select(6);
    useAppStore.getState().applyRemoval(3, { bytes: 1, files: 1, dirs: 0, parent: 0, next: 8 }, true);
    expect(useAppStore.getState().selectedId).toBeNull();
  });

  it('never lets a total go below zero', () => {
    scanned();
    useAppStore.getState().applyRemoval(5, { bytes: 1e9, files: 9, dirs: 9, parent: 0, next: null }, false);
    expect(useAppStore.getState().root).toMatchObject({ size: 0, files: 0, dirs: 0 });
  });

  it('moves the focus to the parent when the focused folder is removed', () => {
    scanned();
    useAppStore.getState().setFocus(3, [
      { id: 0, name: 'C:' },
      { id: 3, name: 'Users' },
    ]);
    useAppStore.getState().applyRemoval(3, { bytes: 10, files: 1, dirs: 1, parent: 0, next: null }, false);
    const s = useAppStore.getState();
    expect(s.focusId).toBe(0);
    expect(s.focusPath.map((c) => c.id)).toEqual([0]);
    expect(s.reveal?.path).toEqual([0]);
  });

  it('keeps the focus when something inside it is removed', () => {
    scanned();
    useAppStore.getState().applyRemoval(5, { bytes: 1, files: 1, dirs: 0, parent: 0, next: null }, false);
    expect(useAppStore.getState().focusId).toBe(0);
  });
});

describe('store applyBatchRemoval', () => {
  beforeEach(() => useAppStore.getState().reset());
  const batch = (moved: { id: number; parent: number; bytes: number }[]) => ({
    moved: moved.map((m) => ({ ...m, files: 1, dirs: 0 })),
    failed: [], stopped: false,
    bytes: moved.reduce((n, m) => n + m.bytes, 0),
    files: moved.length,
    dirs: 0,
  });

  it('applies every removal at once: totals, one generation bump, one invalidation', () => {
    scanned();
    const before = useAppStore.getState();
    before.applyBatchRemoval(batch([
      { id: 5, parent: 0, bytes: 30 },
      { id: 6, parent: 3, bytes: 20 },
    ]), false);
    const s = useAppStore.getState();
    expect(s.root).toMatchObject({ size: 50, files: 0 });
    expect(s.stats).toMatchObject({ bytes: 50 });
    expect(s.generation).toBe(before.generation + 1);
    expect(s.invalidation).toMatchObject({ seq: 1, all: true });
  });

  it('drops a selection that went along', () => {
    scanned();
    useAppStore.getState().select(9);
    useAppStore.getState().applyBatchRemoval(batch([{ id: 6, parent: 3, bytes: 1 }]), true);
    expect(useAppStore.getState().selectedId).toBeNull();
  });

  it('keeps an unaffected selection and moves the focus out of a removed folder', () => {
    scanned();
    useAppStore.getState().setFocus(3, [
      { id: 0, name: 'C:' },
      { id: 3, name: 'Users' },
    ]);
    useAppStore.getState().select(7);
    useAppStore.getState().applyBatchRemoval(batch([{ id: 3, parent: 0, bytes: 1 }]), false);
    const s = useAppStore.getState();
    expect(s.selectedId).toBe(7);
    expect(s.focusId).toBe(0);
  });

  it('ignores an empty batch', () => {
    scanned();
    const before = useAppStore.getState().generation;
    useAppStore.getState().applyBatchRemoval(batch([]), false);
    expect(useAppStore.getState().generation).toBe(before);
  });
});

describe('showFolder', () => {
  const step = (id: number, name: string) => ({ id, name, position: 0 });
  beforeEach(() => {
    useAppStore.getState().reset();
    scanned();
    useAppStore.setState({ resultView: 'history', selectedId: 7 });
  });

  it('opens the folder on the map and leaves nothing selected that could be deleted', () => {
    const scanId = useAppStore.getState().resultScanId!;
    useAppStore.getState().showFolder(scanId, [step(0, 'C:'), step(4, 'Downloads')]);
    const s = useAppStore.getState();
    expect(s.resultView).toBe('map');
    expect(s.selectedId).toBeNull();
    expect(s.focusId).toBe(4);
    expect(s.focusPath).toEqual([{ id: 0, name: 'C:' }, { id: 4, name: 'Downloads' }]);
    expect(s.reveal?.path).toEqual([0, 4]);
  });

  it('opens the scanned folder itself', () => {
    useAppStore.getState().showFolder(useAppStore.getState().resultScanId!, [step(0, 'C:')]);
    expect(useAppStore.getState().focusPath).toEqual([{ id: 0, name: 'C:' }]);
  });

  it('ignores an answer about another result', () => {
    const before = useAppStore.getState();
    before.showFolder(before.resultScanId! + 1, [step(0, 'C:'), step(4, 'Downloads')]);
    expect(useAppStore.getState().resultView).toBe('history');
    expect(useAppStore.getState().selectedId).toBe(7);
  });
});

describe('snapshot comparison', () => {
  const info = {
    label: 'C:',
    created_unix_ms: 1_700_000_000_000,
    total_delta: 500,
    added: { bytes: 600, count: 3 },
    removed: { bytes: 100, count: 1 },
  };
  beforeEach(() => useAppStore.getState().reset());

  it('setBaseline stores the comparison and asks views to refetch', () => {
    scanned();
    const before = useAppStore.getState();
    before.setBaseline(info);
    const s = useAppStore.getState();
    expect(s.baseline).toEqual(info);
    expect(s.generation).toBe(before.generation + 1);
    expect(s.baselineSeq).toBe(before.baselineSeq + 1);
    s.setBaseline(null);
    expect(useAppStore.getState().baseline).toBeNull();
    expect(useAppStore.getState().generation).toBe(before.generation + 2);
  });

  it('toggling the comparison keeps the focus and selection', () => {
    scanned();
    const st = useAppStore.getState();
    st.setFocus(5);
    st.select(7);
    const before = useAppStore.getState();
    before.setBaseline(info);
    let s = useAppStore.getState();
    expect([s.focusId, s.selectedId]).toEqual([before.focusId, before.selectedId]);
    s.setBaseline(null);
    s = useAppStore.getState();
    expect([s.focusId, s.selectedId]).toEqual([before.focusId, before.selectedId]);
  });

  it('a removal lowers the net change by the removed bytes', () => {
    scanned();
    useAppStore.getState().setBaseline(info);
    useAppStore.getState().applyRemoval(5, { bytes: 40, files: 1, dirs: 0, parent: 0, next: null }, false);
    expect(useAppStore.getState().baseline?.total_delta).toBe(460);
  });

  it('an interrupted scan leaves the comparison of the shown result alone', () => {
    for (const cause of ['cancelled', 'other'] as const) {
      scanned();
      useAppStore.getState().setBaseline(info);
      useAppStore.getState().beginScan('C');
      expect(useAppStore.getState().baseline).toEqual(info);
      useAppStore.getState().scanResolved(2);
      useAppStore.getState().handleError({ scan_id: 2, cause, message: 'boom' });
      expect(useAppStore.getState()).toMatchObject({ scanning: false, baseline: info, resultScanId: 1 });
      useAppStore.getState().reset();
    }
  });

  it('a new result never keeps the previous comparison', () => {
    scanned();
    useAppStore.getState().setBaseline(info);
    useAppStore.getState().handleDone(done(1));
    expect(useAppStore.getState().baseline).toBeNull();
  });
});

describe('excluded summary', () => {
  beforeEach(() => useAppStore.getState().reset());

  const finish = (excluded?: ScanDone['excluded']) => {
    const s = useAppStore.getState();
    s.beginScan('C');
    s.scanResolved(1);
    useAppStore.getState().handleDone({ ...done(1), excluded });
  };

  it('is kept from the done event when something was excluded', () => {
    finish({ items: 3, bytes: 4096 });
    expect(useAppStore.getState().excluded).toEqual({ items: 3, bytes: 4096 });
  });

  it('is null when nothing was excluded', () => {
    finish({ items: 0, bytes: 0 });
    expect(useAppStore.getState().excluded).toBeNull();
    useAppStore.getState().reset();
    finish();
    expect(useAppStore.getState().excluded).toBeNull();
  });
});

describe('recent scans', () => {
  beforeEach(() => useAppStore.getState().reset());

  it('records a finished scan once, newest first', () => {
    const s = useAppStore.getState();
    s.beginScan('C:');
    s.scanResolved(1);
    s.handleDone(done(1));
    s.beginScan('D:');
    s.scanResolved(2);
    s.handleDone(done(2));
    s.beginScan('C:');
    s.scanResolved(3);
    s.handleDone(done(3));
    expect(useAppStore.getState().recentScans.map((r) => r.target)).toEqual(['C:', 'D:']);
  });

  it('ignores a scan that failed', () => {
    const s = useAppStore.getState();
    s.beginScan('C:');
    s.scanResolved(1);
    s.handleError({ scan_id: 1, cause: 'other', message: 'boom' });
    expect(useAppStore.getState().recentScans).toEqual([]);
  });
});

describe('opened snapshots', () => {
  beforeEach(() => useAppStore.getState().reset());

  const opened = (scanId: number): OpenedSnapshot => ({
    scan_id: scanId,
    target: 'C:',
    files: 5,
    dirs: 2,
    bytes: 100,
    root: node(0, 'C:'),
    source: { kind: 'snapshot', created_unix_ms: 1234 },
  });

  it('shows the snapshot as a read-only result and leaves the recent scans alone', () => {
    scanned();
    const before = useAppStore.getState().recentScans;
    useAppStore.getState().setBaseline({
      label: 'C:', created_unix_ms: 1, total_delta: 5,
      added: { bytes: 0, count: 0 }, removed: { bytes: 0, count: 0 },
    });
    useAppStore.getState().handleOpened(opened(7));
    const s = useAppStore.getState();
    expect(s.resultScanId).toBe(7);
    expect(s.resultSource).toEqual({ kind: 'snapshot', created_unix_ms: 1234 });
    expect(s.resultTarget).toBe('C:');
    expect(s.target).toBe('C');
    expect(s.baseline).toBeNull();
    expect(s.scanning).toBe(false);
    expect(s.stats?.files).toBe(5);
    expect(s.focusPath).toEqual([{ id: 0, name: 'C:' }]);
    expect(s.recentScans).toBe(before);
    expect(acceptEvent(s.gate, 7)).toBe(true);
  });

  it('becomes live again after a scan finishes', () => {
    useAppStore.getState().handleOpened(opened(7));
    const s = useAppStore.getState();
    s.beginScan('C:');
    s.scanResolved(8);
    useAppStore.getState().handleDone(done(8));
    expect(useAppStore.getState().resultSource).toEqual({ kind: 'live', finished_unix_ms: 1_700_000_000_000 });
  });
});
