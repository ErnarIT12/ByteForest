import { describe, expect, it } from 'vitest';
import type { SearchSort } from './api';
import {
  FOLDER_KINDS,
  NO_FILTERS,
  filterOf,
  hasFilters,
  nextSort,
  shownOptions,
  sortDirection,
  summaryText,
  type SearchFilters,
} from './searchModel';

const filters = (over: Partial<SearchFilters>): SearchFilters => ({ ...NO_FILTERS, ...over });

describe('filterOf', () => {
  it('asks for everything when nothing is set', () => {
    expect(filterOf(NO_FILTERS, 'size_desc', 1)).toEqual({
      kind: 'files', name: '', extension: '', min_size: 0, sort: 'size_desc',
    });
  });

  it('leaves out what belongs to the other kind', () => {
    const both = filters({ extension: 'iso', category: 'video', folders: 'venv', minSize: 5, unchangedDays: 365 });
    expect(filterOf(both, 'name_asc', 1)).toEqual({
      kind: 'files', name: '', extension: 'iso', category: 'video', min_size: 5, unchanged_days: 365,
      sort: 'name_asc',
    });
    expect(filterOf({ ...both, kind: 'folders' }, 'name_asc', 1)).toEqual({
      kind: 'folders', name: '', extension: '', names: ['.venv', 'venv'], min_size: 5, unchanged_days: 365,
      sort: 'name_asc',
    });
  });

  it('stays in a folder only in the scan that it belongs to', () => {
    const inFolder = filters({ scope: { scanId: 4, id: 17, name: 'Movies' } });
    expect(filterOf(inFolder, 'size_desc', 4).under).toBe(17);
    // The same number is another folder in another scan.
    expect(filterOf(inFolder, 'size_desc', 5)).not.toHaveProperty('under');
  });

  it('never leads to the history of a project', () => {
    for (const names of Object.values(FOLDER_KINDS)) expect(names).not.toContain('.git');
  });
});

describe('hasFilters', () => {
  it('counts only what has an effect on what is shown', () => {
    expect(hasFilters(NO_FILTERS)).toBe(false);
    for (const set of [{ name: 'a' }, { minSize: 1 }, { unchangedDays: 1 }]) {
      expect(hasFilters(filters(set))).toBe(true);
      expect(hasFilters(filters({ ...set, kind: 'folders' }))).toBe(true);
    }
    for (const set of [{ extension: 'iso' }, { category: 'video' as const }]) {
      expect(hasFilters(filters(set))).toBe(true);
      expect(hasFilters(filters({ ...set, kind: 'folders' }))).toBe(false);
    }
    expect(hasFilters(filters({ folders: 'target' }))).toBe(false);
    expect(hasFilters(filters({ folders: 'target', kind: 'folders' }))).toBe(true);
    // The folder has a line of its own that says so and ends it.
    expect(hasFilters(filters({ scope: { scanId: 1, id: 1, name: 'a' } }))).toBe(false);
  });
});

describe('sorting', () => {
  it('starts with what is useful for a cleanup and turns around with every further click', () => {
    expect(nextSort('modified', 'size_desc')).toBe('modified_asc');
    expect(nextSort('modified', 'modified_asc')).toBe('modified_desc');
    expect(nextSort('modified', 'modified_desc')).toBe('modified_asc');
    expect(nextSort('size', 'modified_asc')).toBe('size_desc');
    expect(nextSort('size', 'size_desc')).toBe('size_asc');
    expect(nextSort('name', 'size_desc')).toBe('name_asc');
    expect(nextSort('name', 'name_asc')).toBe('name_desc');
  });

  it('tells the direction of the sorted column and nothing about the others', () => {
    expect(sortDirection('size', 'size_desc')).toBe('descending');
    expect(sortDirection('size', 'size_asc')).toBe('ascending');
    expect(sortDirection('modified', 'modified_asc')).toBe('ascending');
    expect(sortDirection('name', 'name_desc')).toBe('descending');
    expect(sortDirection('name', 'size_desc')).toBeUndefined();
    expect(sortDirection('modified', 'size_desc')).toBeUndefined();
  });
});

describe('shownOptions', () => {
  const all = ['video', 'archive', 'media'] as const;

  it('hides what there is nothing of, except when it is chosen', () => {
    const sizes = { video: 10, archive: 0, media: 5 };
    expect(shownOptions(all, '', sizes)).toEqual(['video', 'media']);
    expect(shownOptions(all, 'archive', sizes)).toEqual(['video', 'archive', 'media']);
  });

  it('waits for the sizes, but shows everything when they cannot be had', () => {
    expect(shownOptions(all, '', null)).toEqual([]);
    expect(shownOptions(all, 'media', null)).toEqual(['media']);
    expect(shownOptions(all, '', {})).toEqual([...all]);
  });
});

describe('summaryText', () => {
  const text = (total: number, folders = false, sort: SearchSort = 'size_desc') =>
    summaryText({ total, total_bytes: 3 * 1024 ** 2, files: [] }, folders, sort);

  it('tells how much there is and what comes first', () => {
    expect(text(1234)).toBe('1,234 files · 3.0 MB · largest first');
    expect(text(1)).toBe('1 file · 3.0 MB · largest first');
    expect(text(1, true, 'modified_asc')).toBe('1 folder · 3.0 MB · oldest first');
    expect(text(2, true, 'name_desc')).toBe('2 folders · 3.0 MB · Z to A');
  });

  it('says when there is nothing', () => {
    expect(text(0)).toBe('No matching files');
    expect(text(0, true)).toBe('No matching folders');
  });
});
