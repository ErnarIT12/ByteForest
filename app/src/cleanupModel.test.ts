import { describe, expect, it } from 'vitest';
import type { CleanupGroup, CleanupItem, CleanupRule } from './api';
import { folderAbove, idsOf, pickedIn, ruleText, sectionsOf } from './cleanupModel';

const item = (id: number, path: string, bytes = 1): CleanupItem => ({
  id, path, bytes, name: path.slice(path.lastIndexOf('/') + 1), is_dir: true, newest: 0,
});

/** A group of `items`; what is safe can be taken all at once. */
const group = (items: CleanupItem[], over: Partial<CleanupGroup> = {}): CleanupGroup => ({
  rule: 'package_cache', level: 'safe', bytes: 0, count: items.length, items,
  ids: (over.level ?? 'safe') === 'safe' ? items.map(({ id }) => id) : [],
  ...over,
});

describe('sectionsOf', () => {
  it('puts what is safe first and the largest group of a level on top', () => {
    const of = (rule: CleanupRule, level: CleanupGroup['level'], bytes: number) =>
      group([], { rule, level, bytes });
    const sections = sectionsOf([
      of('temp_files', 'safe', 10),
      of('package_cache', 'safe', 30),
      of('hibernation', 'manual', 90),
      of('ai_models', 'review', 5),
    ]);
    expect(sections.map(({ level, bytes, groups }) => [level, bytes, groups.map((g) => g.rule)])).toEqual([
      ['safe', 40, ['package_cache', 'temp_files']],
      ['review', 5, ['ai_models']],
      ['manual', 90, ['hibernation']],
    ]);
  });

  it('leaves out levels without a group', () => {
    const [only, ...others] = sectionsOf([group([], { level: 'review', rule: 'ai_models' })]);
    expect(only.level).toBe('review');
    expect(others).toEqual([]);
    expect(sectionsOf([])).toEqual([]);
  });
});

describe('folderAbove', () => {
  it('finds the selected folder that an entry lies in, at any depth', () => {
    const folders = new Set(['/home/me/api', 'C:\\Users\\me']);
    expect(folderAbove('/home/me/api/target', folders)).toBe('/home/me/api');
    expect(folderAbove('/home/me/api/a/b/target', folders)).toBe('/home/me/api');
    expect(folderAbove('C:\\Users\\me\\AppData\\Local\\Temp', folders)).toBe('C:\\Users\\me');
  });

  it('does not take a similar name, the entry itself or something in it for one', () => {
    const folders = new Set(['/home/me/api']);
    expect(folderAbove('/home/me/api-2/target', folders)).toBeNull();
    expect(folderAbove('/home/me/api', folders)).toBeNull();
    expect(folderAbove('/home/me', folders)).toBeNull();
    // Here a backslash belongs to the name.
    expect(folderAbove('/home/me/api\\target', folders)).toBeNull();
  });
});

describe('pickedIn', () => {
  const three = group([item(1, '/a/one'), item(2, '/a/two'), item(3, '/b/three')]);

  it('counts what is selected and what goes with a selected folder, every item once', () => {
    expect(pickedIn(three, new Set(), new Set())).toEqual({ total: 3, selected: 0, within: 0 });
    expect(pickedIn(three, new Set([1, 9]), new Set())).toEqual({ total: 3, selected: 1, within: 0 });
    expect(pickedIn(three, new Set([3]), new Set(['/a']))).toEqual({ total: 3, selected: 3, within: 2 });
    expect(pickedIn(three, new Set([1]), new Set(['/a']))).toEqual({ total: 3, selected: 2, within: 2 });
  });

  it('counts the items of a large group that are not listed', () => {
    const large = group([item(1, '/a/one')], { ids: [1, 2, 3], count: 3 });
    expect(idsOf(large)).toEqual([1, 2, 3]);
    expect(pickedIn(large, new Set([2, 3]), new Set(['/a']))).toEqual({ total: 3, selected: 3, within: 1 });
  });

  it('counts the listed items of a group that is not taken all at once', () => {
    const review = group([item(1, '/a/one'), item(2, '/a/two')], { level: 'review', rule: 'ai_models' });
    expect(idsOf(review)).toEqual([1, 2]);
    expect(pickedIn(review, new Set([2]), new Set())).toEqual({ total: 2, selected: 1, within: 0 });
  });
});

describe('ruleText', () => {
  it('names the bin and the tools of the system it runs on', () => {
    expect(ruleText('recycle_bin', false).title).toBe('Recycle Bin');
    expect(ruleText('recycle_bin', true).title).toBe('Trash');
    expect(ruleText('device_backups', true).how).toMatch(/Finder/);
    expect(ruleText('device_backups', false).how).not.toMatch(/Finder/);
    expect(ruleText('temp_files', true)).toEqual(ruleText('temp_files', false));
  });

  it('says how to free what cannot be moved, and only that', () => {
    const manual: CleanupRule[] = [
      'previous_windows', 'hibernation', 'recycle_bin', 'update_downloads', 'virtual_disks', 'device_backups',
    ];
    for (const rule of manual) expect(ruleText(rule, false).how, rule).toBeTruthy();
    for (const rule of ['temp_files', 'dependencies'] as const) expect(ruleText(rule, false).how).toBeUndefined();
  });
});
