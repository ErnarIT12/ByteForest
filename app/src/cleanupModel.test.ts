import { describe, expect, it } from 'vitest';
import type { CleanupGroup, CleanupItem, CleanupRule } from './api';
import { idsOf, ruleText, sectionsOf } from './cleanupModel';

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

describe('idsOf', () => {
  it('names all items of a group that can be taken at once and the listed ones of another', () => {
    expect(idsOf(group([item(1, '/a/one')], { ids: [1, 2, 3], count: 3 }))).toEqual([1, 2, 3]);
    const review = group([item(1, '/a/one'), item(2, '/a/two')], { level: 'review', rule: 'ai_models' });
    expect(idsOf(review)).toEqual([1, 2]);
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
