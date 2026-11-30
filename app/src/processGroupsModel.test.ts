import { describe, expect, it } from 'vitest';
import type { ProcessGroup, ProcessInfo } from './api';
import {
  GROUP_CHILD_LIMIT,
  barWidthPct,
  formatCpuPct,
  isExpandable,
  maxMetric,
  orderGroups,
  parseProcessSort,
  pruneKeys,
  toggleKey,
  visibleMembers,
} from './processGroupsModel';

const member = (pid: number, memory_bytes: number, cpu_pct: number): ProcessInfo => ({
  name: 'app.exe',
  pid,
  memory_bytes,
  cpu_pct,
});

const group = (key: string, memory_bytes: number, cpu_pct: number, count = 1): ProcessGroup => ({
  key,
  name: key,
  member_count: count,
  memory_bytes,
  cpu_pct,
  members: [],
});

describe('orderGroups', () => {
  const groups = [group('b', 500, 2), group('a', 500, 2), group('c', 900, 0.1), group('d', 100, 9)];

  it('orders by memory, then CPU, then name', () => {
    expect(orderGroups(groups, 'memory').map((g) => g.key)).toEqual(['c', 'a', 'b', 'd']);
  });

  it('orders by CPU, then memory, then name', () => {
    expect(orderGroups(groups, 'cpu').map((g) => g.key)).toEqual(['d', 'a', 'b', 'c']);
  });

  it('does not mutate its input and tolerates NaN readings', () => {
    const input = [group('x', 1, Number.NaN), group('y', 2, 1)];
    expect(orderGroups(input, 'cpu').map((g) => g.key)).toEqual(['y', 'x']);
    expect(input.map((g) => g.key)).toEqual(['x', 'y']);
  });
});

describe('bars', () => {
  it('scales relative to the maximum of the active metric', () => {
    const groups = [group('a', 1000, 4), group('b', 500, 8)];
    expect(maxMetric(groups, 'memory')).toBe(1000);
    expect(maxMetric(groups, 'cpu')).toBe(8);
    expect(barWidthPct(500, 1000)).toBe(50);
    expect(barWidthPct(1000, 1000)).toBe(100);
  });

  it('keeps a sliver for tiny values and no bar for zero or invalid input', () => {
    expect(barWidthPct(1, 1000)).toBe(2);
    expect(barWidthPct(0, 1000)).toBe(0);
    expect(barWidthPct(5, 0)).toBe(0);
    expect(barWidthPct(Number.NaN, 10)).toBe(0);
    expect(barWidthPct(50, 10)).toBe(100);
  });
});

describe('visibleMembers', () => {
  it('sorts by the active metric', () => {
    const members = [member(1, 10, 5), member(2, 30, 1), member(3, 20, 9)];
    const g = { members, member_count: 3 };
    expect(visibleMembers(g, 'memory').shown.map((m) => m.pid)).toEqual([2, 3, 1]);
    expect(visibleMembers(g, 'cpu').shown.map((m) => m.pid)).toEqual([3, 1, 2]);
    expect(visibleMembers(g, 'cpu').more).toBe(0);
  });

  it('caps children at the limit and reports the remainder including the backend cap', () => {
    const members = Array.from({ length: 12 }, (_, i) => member(i, 100 - i, 0));
    expect(visibleMembers({ members, member_count: 12 }, 'memory').shown).toHaveLength(GROUP_CHILD_LIMIT);
    expect(visibleMembers({ members, member_count: 12 }, 'memory').more).toBe(2);
    expect(visibleMembers({ members: members.slice(0, 10), member_count: 24 }, 'memory').more).toBe(14);
  });
});

describe('helpers', () => {
  it('treats only multi-process groups as expandable', () => {
    expect(isExpandable({ member_count: 1 })).toBe(false);
    expect(isExpandable({ member_count: 2 })).toBe(true);
  });

  it('formats CPU with one decimal', () => {
    expect(formatCpuPct(3.46)).toBe('3.5%');
    expect(formatCpuPct(0)).toBe('0.0%');
    expect(formatCpuPct(Number.NaN)).toBe('0.0%');
  });

  it('parses a stored sort defensively', () => {
    expect(parseProcessSort('cpu')).toBe('cpu');
    expect(parseProcessSort('memory')).toBe('memory');
    expect(parseProcessSort('size')).toBe('memory');
    expect(parseProcessSort(null)).toBe('memory');
  });
});

describe('expanded keys', () => {
  it('toggles a key without mutating the previous set', () => {
    const empty = new Set<string>();
    const open = toggleKey(empty, 'chrome.exe');
    expect([...open]).toEqual(['chrome.exe']);
    expect(empty.size).toBe(0);
    expect(toggleKey(open, 'chrome.exe').size).toBe(0);
  });

  it('keeps the same set while groups persist and drops keys that disappear', () => {
    const open = new Set(['a', 'b']);
    expect(pruneKeys(open, ['a', 'b', 'c'])).toBe(open);
    expect([...pruneKeys(open, ['b', 'c'])]).toEqual(['b']);
    expect(pruneKeys(open, []).size).toBe(0);
  });
});
