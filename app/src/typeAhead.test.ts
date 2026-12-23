import { describe, expect, it } from 'vitest';
import { findTyped, typeKey } from './typeAhead';

describe('typeKey', () => {
  it('collects a name until there is a pause', () => {
    const first = typeKey(null, 'd', 1000)!;
    const second = typeKey(first, 'o', 1600)!;
    expect(second.text).toBe('do');
    expect(typeKey(second, 'w', 2400)!.text).toBe('w');
  });

  it('takes a space only inside a name, and no other keys', () => {
    expect(typeKey(null, ' ', 0)).toBeNull();
    expect(typeKey({ text: 'my', at: 0 }, ' ', 100)!.text).toBe('my ');
    expect(typeKey({ text: 'my', at: 0 }, ' ', 5000)).toBeNull();
    for (const key of ['Enter', 'Shift', 'F5', 'Dead']) expect(typeKey(null, key, 0)).toBeNull();
    expect(typeKey(null, '𝒳', 0)!.text).toBe('𝒳');
  });
});

describe('findTyped', () => {
  const names = ['me', 'Documents', null, 'Downloads', 'dist', 'Музыка', 'Cafe\u0301'];
  const find = (current: number, typed: string) => findTyped(names.length, (i) => names[i], current, typed);

  it('goes from match to match with one character, around the end', () => {
    expect(find(0, 'd')).toBe(1);
    expect(find(1, 'd')).toBe(3);
    expect(find(3, 'dd')).toBe(4);
    expect(find(4, 'D')).toBe(1);
    expect(find(-1, 'm')).toBe(0);
  });

  it('stays on a match while more of its name is typed', () => {
    expect(find(1, 'do')).toBe(1);
    expect(find(1, 'dow')).toBe(3);
    expect(find(3, 'doc')).toBe(1);
  });

  it('finds the only match again, and nothing where there is none', () => {
    expect(find(5, 'м')).toBe(5);
    expect(find(0, 'x')).toBe(-1);
    expect(findTyped(0, () => null, -1, 'x')).toBe(-1);
  });

  it('knows a letter in either of its spellings', () => {
    expect(find(0, 'café')).toBe(6);
  });
});
