import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ searchFiles: vi.fn(), folderBreakdown: vi.fn() }));
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), ...api }));

import type { FileFilter, SearchResults } from './api';
import { PAGE_SIZE, openFilesIn, useFileSearch } from './fileSearch';
import { NO_FILTERS } from './searchModel';
import { useAppStore } from './store';

const search = () => useFileSearch.getState();
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const found = (total: number): SearchResults => ({ total, total_bytes: total, files: [] });
/** What is kept of the answer `found(total)` to a question about files, the largest first. */
const kept = (total: number) => ({ ...found(total), kind: 'files', sort: 'size_desc' });
/** Lets the next search wait until the returned function answers it. */
const pending = () => {
  let answer: (results: SearchResults) => void = () => {};
  api.searchFiles.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
  return (results: SearchResults) => answer(results);
};
const asked = (): FileFilter => api.searchFiles.mock.lastCall![1];

beforeEach(() => {
  vi.resetAllMocks();
  useFileSearch.setState(useFileSearch.getInitialState(), true);
  useAppStore.getState().reset();
  useAppStore.setState({ resultScanId: 1, rootId: 0, resultView: 'map' });
  api.searchFiles.mockResolvedValue(found(1));
});

describe('load', () => {
  it('asks every question once and again when the tree has changed', async () => {
    search().load(1, 5);
    search().load(1, 5);
    await settle();
    search().load(1, 5);
    expect(api.searchFiles).toHaveBeenCalledTimes(1);
    search().load(1, 6);
    expect(api.searchFiles).toHaveBeenCalledTimes(2);
    search().change({ minSize: 10 });
    search().load(1, 6);
    expect(asked().min_size).toBe(10);
  });

  it('keeps the rows until there are others and drops an answer that comes too late', async () => {
    api.searchFiles.mockResolvedValueOnce(found(3));
    search().load(1, 1);
    await settle();
    expect(search()).toMatchObject({ found: kept(3), loading: false });
    const slow = pending();
    search().change({ name: 'a' });
    search().load(1, 1);
    expect(search()).toMatchObject({ found: kept(3), loading: true });
    const newer = pending();
    search().change({ name: 'ab' });
    search().load(1, 1);
    newer(found(7));
    await settle();
    slow(found(9));
    await settle();
    expect(search()).toMatchObject({ found: kept(7), loading: false });
  });

  it('knows what an answer lists while the next question is about something else', async () => {
    search().load(1, 1);
    await settle();
    pending();
    search().change({ kind: 'folders' });
    search().sortBy('name');
    search().load(1, 1);
    expect(search()).toMatchObject({ kind: 'folders', sort: 'name_asc', found: kept(1), loading: true });
  });

  it('shows nothing of another scan, whose numbers mean other files', async () => {
    search().load(1, 1);
    await settle();
    const later = pending();
    search().load(2, 2);
    expect(search()).toMatchObject({ found: null, loading: true });
    later(found(4));
    await settle();
    expect(search().found).toEqual(kept(4));
  });

  it('tells about a failure and asks again next time', async () => {
    api.searchFiles.mockRejectedValueOnce(new Error('scan results have changed'));
    search().load(1, 1);
    await settle();
    expect(search()).toMatchObject({ found: null, loading: false, error: 'scan results have changed' });
    search().load(1, 1);
    expect(search()).toMatchObject({ loading: true, error: null });
    await settle();
    expect(search()).toMatchObject({ found: kept(1), loading: false, error: null });
  });

  it('starts at the top of another list, but stays where it is when only the tree changes', async () => {
    search().load(1, 1);
    await settle();
    const list = search().list;
    useFileSearch.setState({ rows: PAGE_SIZE * 3, top: 5000 });
    search().load(1, 2);
    await settle();
    expect(search()).toMatchObject({ rows: PAGE_SIZE * 3, top: 5000, list });
    search().sortBy('modified');
    search().load(1, 2);
    expect(search().rows).toBe(PAGE_SIZE * 3);
    await settle();
    expect(search()).toMatchObject({ rows: PAGE_SIZE, top: 0 });
    expect(search().list).not.toBe(list);
  });
});

describe('filters', () => {
  it('survive a new scan, except for the folder', () => {
    search().change({ name: 'log', scope: { scanId: 1, id: 7, name: 'app' } });
    search().load(1, 1);
    expect(asked()).toMatchObject({ name: 'log', under: 7 });
    search().load(2, 2);
    expect(asked()).toMatchObject({ name: 'log' });
    expect(asked()).not.toHaveProperty('under');
  });

  it('are all reset at once, but the folder, the order and the kind stay', () => {
    const scope = { scanId: 1, id: 7, name: 'app' };
    search().change({ kind: 'folders', name: 'a', folders: 'venv', unchangedDays: 365, minSize: 1, scope });
    search().sortBy('modified');
    search().reset();
    expect(search()).toMatchObject({ ...NO_FILTERS, kind: 'folders', scope, sort: 'modified_asc' });
  });
});

describe('sizes', () => {
  const categories = [{ category: 'video', bytes: 30, files: 2 }, { category: 'media', bytes: 0, files: 0 }];

  it('tell how much there is of every type of file', async () => {
    api.folderBreakdown.mockResolvedValue({ categories });
    search().loadSizes(1, 1);
    search().loadSizes(1, 1);
    expect(search().sizes.files.of).toBeNull();
    await settle();
    expect(api.folderBreakdown).toHaveBeenCalledExactlyOnceWith(1, 0, 1);
    expect(search().sizes.files.of).toEqual({ video: 30, media: 0 });
  });

  it('tell how much there is of every kind of folder in the folder searched', async () => {
    api.searchFiles.mockImplementation((_scan: number, filter: FileFilter) =>
      Promise.resolve(found(filter.names!.length)));
    search().change({ kind: 'folders', scope: { scanId: 1, id: 7, name: 'app' }, name: 'x', minSize: 5 });
    search().loadSizes(1, 1);
    await settle();
    expect(search().sizes.folders.of).toEqual({ caches: 3, node_modules: 1, target: 1, venv: 2 });
    // The totals of all of them, whatever else is looked for.
    for (const [, filter] of api.searchFiles.mock.calls) {
      expect(filter).toMatchObject({ kind: 'folders', under: 7, name: '', min_size: 0, limit: 0 });
    }
  });

  it('stay until there are others, so that nothing jumps, and a late answer is dropped', async () => {
    api.folderBreakdown.mockResolvedValueOnce({ categories });
    search().loadSizes(1, 1);
    await settle();
    let answer: (breakdown: object) => void = () => {};
    api.folderBreakdown.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    search().loadSizes(1, 2);
    expect(search().sizes.files.of).toEqual({ video: 30, media: 0 });
    api.folderBreakdown.mockResolvedValueOnce({ categories: [{ category: 'media', bytes: 5, files: 1 }] });
    search().change({ scope: { scanId: 1, id: 7, name: 'app' } });
    search().loadSizes(1, 2);
    await settle();
    answer({ categories });
    await settle();
    expect(search().sizes.files.of).toEqual({ media: 5 });
  });

  it('are left out when they cannot be found out', async () => {
    api.folderBreakdown.mockRejectedValue('gone');
    search().loadSizes(1, 1);
    await settle();
    expect(search().sizes.files.of).toEqual({});
  });
});

describe('openFilesIn', () => {
  it('looks for nothing but the wanted type in the folder, the largest first', () => {
    search().change({ name: 'old', kind: 'folders', minSize: 5 });
    search().sortBy('name');
    openFilesIn({ id: 7, name: 'Movies' }, { category: 'video' });
    expect(useAppStore.getState().resultView).toBe('files');
    expect(search()).toMatchObject({
      ...NO_FILTERS, category: 'video', scope: { scanId: 1, id: 7, name: 'Movies' }, sort: 'size_desc',
    });
  });

  it('looks everywhere when the folder is the root of the scan', () => {
    openFilesIn({ id: 0, name: 'C:' }, { extension: 'iso' });
    expect(search()).toMatchObject({ extension: 'iso', scope: null });
  });
});
