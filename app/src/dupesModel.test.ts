import { describe, expect, it } from 'vitest';
import type { DuplicateCopy, DuplicateGroup } from './api';
import {
  COPIES_STEP,
  DUPES_PAGE_SIZE,
  keepChoices,
  keepText,
  listGroups,
  oldestFirst,
  onlyCopyLeft,
  pickCopyToKeep,
  planAutoSelect,
  progressPercent,
  ruleInForce,
  shownCopies,
} from './dupesModel';

const copy = (id: number, path: string, mtime: number): DuplicateCopy => ({
  id,
  name: path.split(/[/\\]/).pop() ?? path,
  path,
  mtime,
  category: 'other',
});

const group = (size: number, copies: DuplicateCopy[]): DuplicateGroup => ({
  size,
  reclaimable: size * Math.max(0, copies.length - 1),
  hash: '0'.repeat(64),
  copies,
});

describe('pickCopyToKeep', () => {
  it('returns null for an empty list', () => {
    expect(pickCopyToKeep([], 'oldest')).toBeNull();
    expect(pickCopyToKeep([], 'newest')).toBeNull();
    expect(pickCopyToKeep([], 'shortestPath')).toBeNull();
  });

  it('picks the smallest positive mtime for oldest and treats <= 0 as unknown/last', () => {
    const unknown = copy(1, '/a', 0);
    const negative = copy(2, '/b', -10);
    const older = copy(3, '/very/long/path/file.bin', 100);
    const newer = copy(4, '/c', 200);
    expect(pickCopyToKeep([unknown, negative, newer, older], 'oldest')?.id).toBe(3);
  });

  it('picks the largest mtime for newest and treats <= 0 as unknown/last', () => {
    const unknown = copy(1, '/a', 0);
    const older = copy(2, '/b', 100);
    const newer = copy(3, '/very/long/path/file.bin', 200);
    expect(pickCopyToKeep([unknown, older, newer], 'newest')?.id).toBe(3);
  });

  it('breaks oldest and newest ties by shorter path, then lexicographical path, then smallest id', () => {
    const longPath = copy(1, '/folder/sub/a.bin', 500);
    const shortB = copy(2, '/b/file.bin', 500);
    const shortAHighId = copy(9, '/a/file.bin', 500);
    const shortALowId = copy(4, '/a/file.bin', 500);
    expect(pickCopyToKeep([longPath, shortB, shortAHighId, shortALowId], 'oldest')?.id).toBe(4);
    expect(pickCopyToKeep([longPath, shortB, shortAHighId, shortALowId], 'newest')?.id).toBe(4);

    // When all mtimes are unknown (<= 0), tie-breaker decides deterministically.
    const u1 = copy(5, '/z/x.bin', 0);
    const u2 = copy(6, '/a/x.bin', 0);
    expect(pickCopyToKeep([u1, u2], 'oldest')?.id).toBe(6);
    expect(pickCopyToKeep([u1, u2], 'newest')?.id).toBe(6);
  });

  it('picks shortest path regardless of mtime and breaks ties lexicographically then by id', () => {
    const olderLong = copy(1, '/archive/2020/file.bin', 10);
    const shortZ = copy(2, '/z/f.bin', 999);
    const shortAHigh = copy(8, '/a/f.bin', 500);
    const shortALow = copy(3, '/a/f.bin', 800);
    expect(pickCopyToKeep([olderLong, shortZ, shortAHigh, shortALow], 'shortestPath')?.id).toBe(3);
  });
});

describe('planAutoSelect', () => {
  it('keeps exactly one copy per multi-copy group and queues the rest', () => {
    const g1 = group(1024, [copy(10, '/long/path/a.bin', 300), copy(11, '/a.bin', 100), copy(12, '/mid/a.bin', 200)]);
    const g2 = group(2048, [copy(20, '/b1.bin', 50), copy(21, '/b2.bin', 90)]);
    const single = group(512, [copy(30, '/solo.bin', 10)]);

    const oldest = planAutoSelect([g1, g2, single], 'oldest');
    expect(oldest.keepIds).toEqual([11, 20]);
    expect(oldest.queueIds).toEqual([10, 12, 21]);

    const newest = planAutoSelect([g1, g2, single], 'newest');
    expect(newest.keepIds).toEqual([10, 21]);
    expect(newest.queueIds).toEqual([11, 12, 20]);

    const shortest = planAutoSelect([g1, g2, single], 'shortestPath');
    expect(shortest.keepIds).toEqual([11, 20]);
    expect(shortest.queueIds).toEqual([10, 12, 21]);
  });

  it('never queues all copies of any group', () => {
    const groups = [
      group(100, [copy(1, '/a', 1), copy(2, '/b', 1)]),
      group(200, [copy(3, '/c', 0), copy(4, '/d', 0), copy(5, '/e', 0)]),
    ];
    for (const rule of ['oldest', 'newest', 'shortestPath'] as const) {
      const { queueIds } = planAutoSelect(groups, rule);
      const queued = new Set(queueIds);
      for (const g of groups) {
        expect(g.copies.some((c) => !queued.has(c.id))).toBe(true);
      }
    }
  });
});

describe('progressPercent and pagination', () => {
  it('computes percentages from bytes first, then files, clamped to 100', () => {
    expect(DUPES_PAGE_SIZE).toBe(50);
    expect(progressPercent(null)).toBe(0);
    expect(progressPercent({ phase: 'Partial', files_done: 1, files_total: 4, bytes_done: 50, bytes_total: 200 })).toBe(25);
    expect(progressPercent({ phase: 'Full', files_done: 3, files_total: 4, bytes_done: 0, bytes_total: 0 })).toBe(75);
    expect(progressPercent({ phase: 'Full', files_done: 10, files_total: 4, bytes_done: 500, bytes_total: 200 })).toBe(100);
  });
});

/** A selection of nothing but the copies with these `ids`. */
const selected = (...ids: number[]) => ({ id }: DuplicateCopy) => ids.includes(id);

describe('the rule in force', () => {
  const old = copy(1, '/deep/down/in/a.bin', 100);
  const middle = copy(2, '/a.bin', 200);
  const young = copy(3, '/x/a.bin', 300);
  const choices = keepChoices([group(10, [old, middle, young])]);

  it('is the one that keeps the very copy that stays', () => {
    expect(ruleInForce(choices, selected(2, 3), null)).toBe('oldest');
    expect(ruleInForce(choices, selected(1, 2), null)).toBe('newest');
    expect(ruleInForce(choices, selected(1, 3), null)).toBe('shortestPath');
  });

  it('is none while more copies stay, or none of them', () => {
    for (const goes of [selected(), selected(2), selected(1, 2, 3)]) {
      expect(ruleInForce(choices, goes, 'oldest')).toBeNull();
    }
    expect(ruleInForce(keepChoices([]), selected(), 'oldest')).toBeNull();
  });

  it('has to be the same one in every group', () => {
    const two = keepChoices([
      group(10, [copy(1, '/a', 100), copy(2, '/longer', 200)]),
      group(20, [copy(3, '/longer', 100), copy(4, '/b', 200)]),
    ]);
    expect(ruleInForce(two, selected(2, 4), null)).toBe('oldest');
    expect(ruleInForce(two, selected(2, 3), null)).toBe('shortestPath');
    expect(ruleInForce(two, selected(1, 3), null)).toBe('newest');
    // Both copies of one group stay and none of the other.
    expect(ruleInForce(two, selected(3, 4), null)).toBeNull();
  });

  it('is the chosen one when several keep the same copy', () => {
    const both = keepChoices([group(10, [copy(1, '/a', 100), copy(2, '/longer', 200)])]);
    expect(ruleInForce(both, selected(2), 'shortestPath')).toBe('shortestPath');
    expect(ruleInForce(both, selected(2), 'newest')).toBe('oldest');
  });
});

describe('onlyCopyLeft', () => {
  const copies = [copy(1, '/a', 0), copy(2, '/b', 0), copy(3, '/c', 0)];

  it('names the copy that stays when all others go', () => {
    expect(onlyCopyLeft(copies, selected(1, 3))).toBe(2);
    expect(onlyCopyLeft(copies, selected(1, 2))).toBe(3);
  });

  it('is null while more of them stay, and when none does', () => {
    for (const goes of [selected(), selected(1), selected(1, 2, 3)]) expect(onlyCopyLeft(copies, goes)).toBeNull();
  });
});

describe('shownCopies', () => {
  const copies = Array.from({ length: 30 }, (_, i) => copy(i, `/${i}`, 0));

  it('lists the first ones, and the one that stays in place of the last of them', () => {
    const ids = (kept: number | null, count = 5) => shownCopies(copies, count, kept).map(({ id }) => id);
    expect(ids(null)).toEqual([0, 1, 2, 3, 4]);
    expect(ids(3)).toEqual([0, 1, 2, 3, 4]);
    expect(ids(28)).toEqual([0, 1, 2, 3, 28]);
    expect(ids(28, 30)).toEqual(copies.map(({ id }) => id));
  });
});

describe('keepText', () => {
  const choices = keepChoices([
    group(10, [copy(1, '/a', 100), copy(2, '/longer', 200), copy(3, '/z', 300)]),
  ]);

  it('names the rule in force, or how many copies stay', () => {
    expect(keepText(choices, selected(2, 3), null)).toBe('Keep oldest');
    expect(keepText(choices, selected(2, 3), 'shortestPath')).toBe('Keep shortest path');
    expect(keepText(choices, selected(1), 'oldest')).toBe('Keep 2 of 3');
    expect(keepText(choices, selected(), 'oldest')).toBe('Keep all');
    expect(keepText(choices, selected(1, 2, 3), 'oldest')).toBe('Keep none');
  });
});

describe('listGroups', () => {
  const many = (id: number, count: number) =>
    ({ ...group(10, Array.from({ length: count }, (_, i) => copy(id + i, `/${id + i}`, count - i))), hash: `${id}` });
  const places = (groups: DuplicateGroup[], more = {}) =>
    listGroups(groups, more).listed.map(({ start, shown, rows }) => [start, shown, rows]);

  it('numbers all rows of the list: every header, its copies and the way to more of them', () => {
    const groups = [many(100, 2), many(200, 12), many(300, 3)];
    expect(places(groups)).toEqual([[0, 2, 3], [3, 10, 12], [15, 3, 4]]);
    expect(listGroups(groups, {}).rows).toBe(19);
  });

  it('shows more copies of the group that was asked for', () => {
    const groups = [many(100, 12), many(200, 150)];
    const { key } = listGroups(groups, {}).listed[1];
    expect(places(groups, { [key]: 1 })).toEqual([[0, 10, 12], [12, 10 + COPIES_STEP, 12 + COPIES_STEP]]);
    expect(places(groups, { [key]: 2 })).toEqual([[0, 10, 12], [12, 150, 151]]);
  });

  it('does not hide a single copy behind a button', () => {
    expect(places([many(1, 11)])).toEqual([[0, 11, 12]]);
  });
});

describe('oldestFirst', () => {
  it('puts the oldest copy first and one without a date last', () => {
    const [{ copies }] = oldestFirst([group(10, [copy(1, '/new', 9), copy(2, '/none', 0), copy(3, '/old', 5)])]);
    expect(copies.map(({ id }) => id)).toEqual([3, 1, 2]);
  });
});
