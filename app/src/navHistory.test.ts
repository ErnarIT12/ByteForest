import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), locateNode: vi.fn() }));

import { locateNode, type LocationStep, type ScanDone, type TrashResult } from './api';
import { MAX_STEPS, trackPlaces, useNavHistory } from './navHistory';
import { useAppStore } from './store';

const app = () => useAppStore.getState();
const way = () => useNavHistory.getState();
const step = (direction: 'back' | 'forward') => way().step(direction);
const show = (resultView: ReturnType<typeof app>['resultView']) => useAppStore.setState({ resultView });

/** The folder `id` straight below the root. */
const stepsTo = (id: number): LocationStep[] =>
  [{ id: 0, name: 'C:', position: 0 }, { id, name: `folder ${id}`, position: 0 }].slice(0, id === 0 ? 1 : 2);
const openFolder = (id: number) => app().setFocus(id, stepsTo(id));

let scanId = 0;
function finishScan(target = 'C:') {
  scanId += 1;
  app().beginScan(target);
  app().handleDone({
    scan_id: scanId,
    root: { id: 0, name: 'C:', size: 1000, files: 5, dirs: 3, is_dir: true },
    stats: { files: 5, dirs: 3, bytes: 1000, elapsed_ms: 1, method: 'Walk', fallback_reason: null, skipped_records: 0, errors: 0 },
    excluded: null,
    finished_unix_ms: 1,
  } as unknown as ScanDone);
}

let stop = () => {};
beforeEach(() => {
  app().reset();
  useNavHistory.setState({ back: [], forward: [] });
  scanId = 0;
  vi.mocked(locateNode).mockReset().mockImplementation(async (_scan, id) => stepsTo(id));
  stop = trackPlaces();
});
afterEach(() => stop());

describe('the way through the app', () => {
  it('leads back through the folders and views that were shown, and forward again', async () => {
    finishScan();
    openFolder(4);
    show('files');
    expect(way().back).toEqual([
      { view: 'map', folder: 4 },
      { view: 'map', folder: 0 },
      { view: 'overview', folder: null },
    ]);

    await step('back');
    expect([app().resultView, app().focusId]).toEqual(['map', 4]);
    await step('back');
    expect([app().resultView, app().focusId]).toEqual(['map', 0]);
    await step('back');
    expect(app().resultView).toBe('overview');
    expect(way().back).toEqual([]);

    await step('forward');
    await step('forward');
    expect([app().resultView, app().focusId]).toEqual(['map', 4]);
    await step('forward');
    expect(app().resultView).toBe('files');
    expect(way().forward).toEqual([]);
  });

  it('goes on from a place that was gone back to, and forgets what lay ahead of it', async () => {
    finishScan();
    openFolder(4);
    await step('back');
    openFolder(5);
    expect(way().forward).toEqual([]);
    expect(way().back[0]).toEqual({ view: 'map', folder: 0 });
  });

  it('counts nothing that leaves the place as it is', () => {
    finishScan();
    const before = way().back;
    app().select(4);
    app().setFocus(0);
    show('map');
    expect(way().back).toBe(before);
  });

  it('is limited, and forgets the oldest places first', () => {
    finishScan();
    for (let id = 1; id <= MAX_STEPS + 10; id += 1) openFolder(id);
    expect(way().back).toHaveLength(MAX_STEPS);
    expect(way().back.at(-1)).toEqual({ view: 'map', folder: 10 });
  });

  it('has nowhere to go at its ends', async () => {
    await step('back');
    await step('forward');
    expect(app().resultView).toBe('overview');
    expect(way().back).toEqual([]);
    expect(way().forward).toEqual([]);
  });
});

describe('a step to a folder', () => {
  it('selects nothing there, so that no key can delete what the user did not pick', async () => {
    finishScan();
    openFolder(4);
    app().goUp();
    expect(app().selectedId).toBe(4);
    await step('back');
    expect([app().focusId, app().selectedId]).toEqual([4, null]);
  });

  it('keeps the selection if the folder was on the map all the time', async () => {
    finishScan();
    openFolder(4);
    app().select(7);
    show('files');
    await step('back');
    expect([app().resultView, app().focusId, app().selectedId]).toEqual(['map', 4, 7]);
    expect(locateNode).not.toHaveBeenCalled();
  });

  it('leaves out folders that are gone', async () => {
    finishScan();
    openFolder(4);
    openFolder(5);
    vi.mocked(locateNode).mockImplementation(async (_scan, id) => {
      if (id === 4) throw new Error('unknown node');
      return stepsTo(id);
    });
    await step('back');
    expect(app().focusId).toBe(0);
    await step('forward');
    expect(app().focusId).toBe(5);
    expect(way().back[0]).toEqual({ view: 'map', folder: 0 });
  });

  it('leaves out the second of two visits if what was in between is gone', async () => {
    finishScan();
    openFolder(4);
    openFolder(0);
    vi.mocked(locateNode).mockRejectedValue(new Error('unknown node'));
    await step('back');
    expect(app().resultView).toBe('overview');
    expect(way()).toMatchObject({ back: [], forward: [{ view: 'map', folder: 0 }] });
  });

  it('stays where it is if nothing else is left', async () => {
    finishScan();
    openFolder(5);
    useNavHistory.setState({ back: [{ view: 'map', folder: 4 }, { view: 'map', folder: 3 }] });
    vi.mocked(locateNode).mockRejectedValue(new Error('unknown node'));
    await step('back');
    expect(app().focusId).toBe(5);
    expect(way()).toMatchObject({ back: [], here: { view: 'map', folder: 5 }, forward: [] });
  });

  it('goes as far as it was pressed, whichever answer comes first', async () => {
    finishScan();
    for (const id of [1, 2, 3]) openFolder(id);
    const answers = new Map<number, () => void>();
    vi.mocked(locateNode).mockImplementation(
      (_scan, id) => new Promise((resolve) => answers.set(id, () => resolve(stepsTo(id)))),
    );
    const presses = [step('back'), step('back')];
    answers.get(1)!();
    answers.get(2)!();
    await Promise.all(presses);
    expect(app().focusId).toBe(1);
    expect(way().forward).toEqual([{ view: 'map', folder: 2 }, { view: 'map', folder: 3 }]);
  });

  it('returns to what is on screen if both of two quick presses lead nowhere', async () => {
    finishScan();
    openFolder(5);
    useNavHistory.setState({ back: [{ view: 'map', folder: 4 }, { view: 'map', folder: 3 }] });
    vi.mocked(locateNode).mockRejectedValue(new Error('unknown node'));
    await Promise.all([step('back'), step('back')]);
    expect(app().focusId).toBe(5);
    expect(way().here).toEqual({ view: 'map', folder: 5 });
    await step('back');
    expect(way()).toMatchObject({ back: [], here: { view: 'map', folder: 5 }, forward: [] });
  });

  it('takes no other news for a place while it waits', async () => {
    finishScan();
    openFolder(4);
    let answer = () => {};
    vi.mocked(locateNode).mockImplementation(
      (_scan, id) => new Promise((resolve) => { answer = () => resolve(stepsTo(id)); }),
    );
    const pressed = step('back');
    app().setElevated(true);
    answer();
    await pressed;
    expect(way()).toMatchObject({
      back: [{ view: 'overview', folder: null }],
      here: { view: 'map', folder: 0 },
      forward: [{ view: 'map', folder: 4 }],
    });
  });

  it('counts what was opened in the meantime as a new place', async () => {
    finishScan();
    for (const id of [1, 2]) openFolder(id);
    let answer = () => {};
    vi.mocked(locateNode).mockImplementation(
      (_scan, id) => new Promise((resolve) => { answer = () => resolve(stepsTo(id)); }),
    );
    const pressed = step('back');
    openFolder(9);
    answer();
    await pressed;
    expect(app().focusId).toBe(9);
    expect(way().here).toEqual({ view: 'map', folder: 9 });
  });
});

describe('a new result', () => {
  it('takes the folders of the old one with it, but not the views', () => {
    finishScan();
    openFolder(4);
    show('files');
    openFolder(5);
    show('map');
    show('history');
    finishScan('D:');
    expect(way().back).toEqual([
      { view: 'history', folder: null },
      { view: 'files', folder: null },
      { view: 'overview', folder: null },
    ]);
    expect(way().here).toEqual({ view: 'map', folder: 0 });
  });

  it('is not a step of its own where the view stays', () => {
    finishScan();
    show('files');
    finishScan();
    expect(app().resultView).toBe('files');
    expect(way().back).toEqual([{ view: 'overview', folder: null }]);
    expect(way().here).toEqual({ view: 'files', folder: null });
  });

  it('leaves the way ahead open only where the view stays', async () => {
    finishScan();
    show('files');
    show('history');
    await step('back');
    finishScan();
    expect(way().here).toEqual({ view: 'files', folder: null });
    expect(way().forward).toEqual([{ view: 'history', folder: null }]);
    finishScan('D:');
    expect(way().here).toEqual({ view: 'map', folder: 0 });
    expect(way().forward).toEqual([]);
  });

  it('ends a step that still waits for its answer', async () => {
    finishScan();
    openFolder(4);
    let refuse = () => {};
    vi.mocked(locateNode).mockImplementation(
      () => new Promise((_resolve, reject) => { refuse = () => reject(new Error('results have changed')); }),
    );
    const pressed = step('back');
    show('settings');
    show('map');
    finishScan();
    const { back, here, forward } = way();
    refuse();
    await pressed;
    expect(way()).toMatchObject({ back, here, forward });
  });
});

describe('a removal', () => {
  const removed = { bytes: 10, files: 1, dirs: 1, parent: 0, next: null } as unknown as TrashResult;

  it('that moves the map to the parent folder is no step', () => {
    finishScan();
    openFolder(4);
    openFolder(5);
    app().applyRemoval(5, removed, false);
    expect(app().focusId).toBe(0);
    expect(way().back).toEqual([
      { view: 'map', folder: 4 },
      { view: 'map', folder: 0 },
      { view: 'overview', folder: null },
    ]);
    expect(way().here).toEqual({ view: 'map', folder: 0 });
  });

  it('leaves no step that would lead to where the user is', () => {
    finishScan();
    openFolder(5);
    app().applyRemoval(5, removed, false);
    expect(way().back).toEqual([{ view: 'overview', folder: null }]);
    expect(way().here).toEqual({ view: 'map', folder: 0 });
  });
});

it('notes nothing any more once it is stopped', () => {
  stop();
  show('settings');
  expect(way().here).toEqual({ view: 'overview', folder: null });
});
