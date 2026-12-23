import { describe, expect, it } from 'vitest';
import { addIds, largest, leftOut, outcomeText, pruneIds, removeIds } from './discardModel';

describe('addIds', () => {
  it('appends new ids once and keeps the order', () => {
    expect(addIds([3], [5, 3, 7, 5], 0)).toEqual([3, 5, 7]);
  });

  it('never queues the root', () => {
    expect(addIds([], [0, 4], 0)).toEqual([4]);
  });

  it('returns the same array when nothing changed', () => {
    const ids = [1, 2];
    expect(addIds(ids, [2, 1], 0)).toBe(ids);
    expect(addIds(ids, [0], 0)).toBe(ids);
  });

  it('stops at the limit', () => {
    expect(addIds([1], [2, 3, 4], null, 3)).toEqual([1, 2, 3]);
  });
});

describe('largest', () => {
  it('names the largest first and leaves the list as it is', () => {
    const items = [{ id: 1, size: 5 }, { id: 2, size: 9 }, { id: 3, size: 7 }];
    expect(largest(items, 2).map((item) => item.id)).toEqual([2, 3]);
    expect(largest(items, 5).map((item) => item.id)).toEqual([2, 3, 1]);
    expect(items.map((item) => item.id)).toEqual([1, 2, 3]);
  });
});

describe('leftOut', () => {
  it('counts every id once that found no room', () => {
    const next = addIds([1], [2, 3, 4, 4, 1], null, 3);
    expect(leftOut(next, [2, 3, 4, 4, 1], null)).toBe(1);
    expect(leftOut(next, [2, 3], null)).toBe(0);
  });

  it('does not count the root, which can never be selected', () => {
    expect(leftOut([1], [0, 1], 0)).toBe(0);
  });
});

describe('removeIds', () => {
  it('drops ids and keeps the array when none of them is queued', () => {
    const ids = [1, 2, 3];
    expect(removeIds(ids, new Set([2, 9]))).toEqual([1, 3]);
    expect(removeIds(ids, new Set([9]))).toBe(ids);
  });
});

describe('pruneIds', () => {
  it('keeps only ids the summary lists, in queue order', () => {
    const summary = { items: [{ id: 9 }, { id: 2 }] };
    expect(pruneIds([2, 5, 9, 7], summary)).toEqual([2, 9]);
  });

  it('returns the same array when nothing vanished', () => {
    const ids = [2, 9];
    expect(pruneIds(ids, { items: [{ id: 9 }, { id: 2 }] })).toBe(ids);
  });

  it('empties the queue for an empty summary', () => {
    expect(pruneIds([1, 2], { items: [] })).toEqual([]);
  });
});

describe('outcomeText', () => {
  const outcome = { moved: 0, bytes: 0, failed: [], stopped: false, error: null };
  const failed = [{ id: 6, name: 'n6', error: 'in use' }];

  it('says what was moved and what was not', () => {
    expect(outcomeText({ ...outcome, moved: 1, bytes: 1024 }, false))
      .toBe('Moved 1 item (1.0 KB) to the Recycle Bin. The space is free once it is emptied.');
    expect(outcomeText({ ...outcome, moved: 2, bytes: 1024, failed }, true))
      .toBe("Moved 2 items (1.0 KB) to the Trash. The space is free once it is emptied. 1 couldn't be moved.");
    expect(outcomeText({ ...outcome, failed }, false)).toBe("Nothing was moved. 1 couldn't be moved.");
  });

  it('says that a stopped batch left the rest selected', () => {
    expect(outcomeText({ ...outcome, moved: 1, bytes: 1024, stopped: true }, true))
      .toBe('Stopped. Moved 1 item (1.0 KB) to the Trash. The space is free once it is emptied. The rest is still selected.');
    expect(outcomeText({ ...outcome, stopped: true }, true))
      .toBe('Stopped. Nothing was moved. The rest is still selected.');
  });

  it('gives the reason when nothing could start', () => {
    expect(outcomeText({ ...outcome, error: 'no scan yet' }, false))
      .toBe('Could not move the items: no scan yet');
  });
});
