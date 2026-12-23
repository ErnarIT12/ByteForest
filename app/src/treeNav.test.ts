import { describe, expect, it } from 'vitest';
import type { Row } from './treeModel';
import { itemRow, rowAfter, waitsForClick } from './treeNav';

const node = (id: number): Row => ({ kind: 'node', id, level: 2 });
const more: Row = { kind: 'more', parent: 0, level: 2 };
const rows: Row[] = [...Array.from({ length: 15 }, (_, id) => node(id)), more, node(16), node(17), more];

describe('rowAfter', () => {
  it('moves by one item and passes lines that load more', () => {
    expect(rowAfter(rows, 3, 'ArrowDown')).toBe(4);
    expect(rowAfter(rows, 14, 'ArrowDown')).toBe(16);
    expect(rowAfter(rows, 16, 'ArrowUp')).toBe(14);
  });

  it('stays on the first and the last item', () => {
    expect(rowAfter(rows, 0, 'ArrowUp')).toBe(0);
    expect(rowAfter(rows, 17, 'ArrowDown')).toBe(17);
    expect(rowAfter(rows, 17, 'PageDown')).toBe(17);
  });

  it('moves by ten rows, or as far as there are items', () => {
    expect(rowAfter(rows, 2, 'PageDown')).toBe(12);
    expect(rowAfter(rows, 5, 'PageDown')).toBe(16);
    expect(rowAfter(rows, 9, 'PageDown')).toBe(17);
    expect(rowAfter(rows, 17, 'PageUp')).toBe(7);
    expect(rowAfter(rows, 4, 'PageUp')).toBe(0);
  });

  it('starts at the top without a place, and leaves other keys alone', () => {
    expect(rowAfter(rows, -1, 'ArrowDown')).toBe(0);
    expect(rowAfter(rows, 9, 'Home')).toBe(0);
    expect(rowAfter(rows, 9, 'End')).toBeNull();
    expect(rowAfter(rows, 9, 'a')).toBeNull();
  });
});

describe('waitsForClick', () => {
  const view = { startIndex: 10, endIndex: 20 };

  it('lets a line on screen load by itself, and one that comes next', () => {
    expect(waitsForClick(15, -1, view)).toBe(false);
    expect(waitsForClick(15, 12, view)).toBe(false);
    expect(waitsForClick(24, 12, view)).toBe(false);
  });

  it('keeps the selected item where it is', () => {
    expect(waitsForClick(15, 16, view)).toBe(true);
    expect(waitsForClick(15, 20, view)).toBe(true);
    // Out of sight it cannot be pushed away.
    expect(waitsForClick(15, 21, view)).toBe(false);
  });

  it('keeps the view where it is', () => {
    expect(waitsForClick(9, -1, view)).toBe(true);
    expect(waitsForClick(10, -1, view)).toBe(false);
  });
});

describe('itemRow', () => {
  it('is -1 where nothing follows', () => {
    expect(itemRow(rows, 18, 1)).toBe(-1);
    expect(itemRow(rows, 18, -1)).toBe(17);
    expect(itemRow([more], 0, -1)).toBe(-1);
  });
});
