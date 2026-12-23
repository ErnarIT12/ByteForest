import { describe, expect, it } from 'vitest';
import type { ChangeEntry } from './api';
import { changesSummary, comparisonText, deltaCell } from './diffView';
import { formatUnixMsFull } from './snapshotsModel';

describe('deltaCell', () => {
  it('shows nothing without a comparison or when nothing changed', () => {
    expect(deltaCell(undefined)).toBeNull();
    expect(deltaCell(null)).toBeNull();
    expect(deltaCell({ status: 'unchanged', delta: 0 })).toBeNull();
  });

  it('badges new entries instead of printing their size', () => {
    expect(deltaCell({ status: 'added', delta: 4096 })).toEqual({
      text: 'New',
      tone: 'added',
    });
  });

  it('prints signed sizes for grown and shrunk entries', () => {
    expect(deltaCell({ status: 'grown', delta: 2048 })).toEqual({
      text: '+2.0 KB',
      tone: 'grown',
    });
    expect(deltaCell({ status: 'shrunk', delta: -1536 })).toEqual({
      text: '−1.5 KB',
      tone: 'shrunk',
    });
  });

  it('badges what is gone instead of printing its size', () => {
    expect(deltaCell({ status: 'removed', delta: -4096 })).toEqual({
      text: 'Gone',
      tone: 'removed',
    });
  });
});

describe('comparisonText', () => {
  const nothing = { bytes: 0, count: 0 };
  const created = Date.UTC(2026, 10, 15, 14, 30);
  const info = { label: 'C:', created_unix_ms: created, total_delta: 2048, added: nothing, removed: nothing };
  const when = formatUnixMsFull(created);

  it('starts with the change, so that a narrow panel cuts the date and not the number', () => {
    expect(comparisonText(info, 'c:')).toBe(`+2.0 KB since ${when}`);
    expect(comparisonText({ ...info, total_delta: -2048 }, 'C:')).toBe(`−2.0 KB since ${when}`);
    expect(comparisonText({ ...info, total_delta: 0 }, 'C:')).toBe(`Same total size since ${when}`);
  });

  it('words the date as the caller wants it', () => {
    const short = (ms: number) => `${ms - created + 5} o'clock`;
    expect(comparisonText(info, 'C:', short)).toBe("+2.0 KB since 5 o'clock");
    expect(comparisonText({ ...info, total_delta: 0 }, 'C:', short)).toBe("Same total size since 5 o'clock");
  });

  it('names the location of a snapshot of another one', () => {
    expect(comparisonText(info, 'D:')).toBe(`+2.0 KB since ${when} · C:`);
  });
});

describe('changesSummary', () => {
  const nothing = { bytes: 0, count: 0 };
  const changes = [{ id: 1 } as ChangeEntry];

  it('adds up what is new and what is gone', () => {
    expect(changesSummary({ added: { bytes: 2048, count: 1200 }, removed: { bytes: 1024, count: 1 }, changes }))
      .toBe('2.0 KB new in 1,200 items · 1.0 KB gone in 1 item · biggest changes first');
  });

  it('leaves out what did not happen', () => {
    expect(changesSummary({ added: nothing, removed: { bytes: 1024, count: 2 }, changes }))
      .toBe('1.0 KB gone in 2 items · biggest changes first');
    expect(changesSummary({ added: nothing, removed: nothing, changes })).toBe('Biggest changes first');
    expect(changesSummary({ added: nothing, removed: nothing, changes: [] }))
      .toBe('No file or folder changed in size since then.');
  });
});
