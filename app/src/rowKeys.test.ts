import { describe, expect, it } from 'vitest';
import { rowForKey } from './rowKeys';

describe('rowForKey', () => {
  it('moves by one row, by a page and to both ends', () => {
    expect(rowForKey('ArrowDown', 3, 40)).toBe(4);
    expect(rowForKey('ArrowUp', 3, 40)).toBe(2);
    expect(rowForKey('PageDown', 3, 40)).toBe(13);
    expect(rowForKey('PageUp', 23, 40)).toBe(13);
    expect(rowForKey('Home', 3, 40)).toBe(0);
    expect(rowForKey('End', 3, 40)).toBe(39);
  });

  it('stops at the ends', () => {
    expect(rowForKey('ArrowUp', 0, 40)).toBe(0);
    expect(rowForKey('ArrowDown', 39, 40)).toBe(39);
    expect(rowForKey('PageUp', 4, 40)).toBe(0);
    expect(rowForKey('PageDown', 35, 40)).toBe(39);
  });

  it('leaves other keys and empty lists alone', () => {
    expect(rowForKey('Enter', 3, 40)).toBeNull();
    expect(rowForKey('a', 3, 40)).toBeNull();
    expect(rowForKey('ArrowDown', 0, 0)).toBeNull();
  });
});
