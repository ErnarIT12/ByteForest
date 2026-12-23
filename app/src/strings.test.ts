import { describe, expect, it } from 'vitest';
import { strings } from './strings';

/** Every text that counts something, told how many there are. */
const counting: Record<string, (count: number) => string> = {
  results: strings.paletteCount,
  excluded: (n) => strings.excludedSummary(n, '5 KB'),
  statusFiles: (n) => strings.statusSummary(n, 2, '5 s', false),
  statusFolders: (n) => strings.statusSummary(2, n, '5 s', false),
  snapshotFiles: (n) => strings.statusSnapshot(n, 2),
  finished: (n) => strings.announceDone(n, '5 s'),
  contents: (n) => strings.contents(n, 0),
  holdsMore: strings.manyHoldMore,
  inCloud: strings.manyInCloud,
  files: (n) => strings.searchCount(n, false),
  folders: (n) => strings.searchCount(n, true),
  changesNew: (n) => strings.changesNew('5 KB', n),
  changesGone: (n) => strings.changesGone('5 KB', n),
  gone: (n) => strings.goneSummary(n, '5 KB'),
  missing: strings.discardMissing,
  copiesLeft: strings.discardCopiesLeft,
  notAdded: (n) => strings.discardFull('50', n),
  chosen: (n) => strings.discardSummary(n, '5 KB'),
  confirm: (n) => strings.discardConfirmTitle(n, 'Trash'),
  moved: (n) => strings.discardMoved(n, '5 KB', 'Trash'),
  suggestions: strings.suggestionCount,
  equalFiles: (n) => strings.dupesCandidatesEstimate(n, 2, '5 KB'),
  equalGroups: (n) => strings.dupesCandidatesEstimate(4, n, '5 KB'),
  groups: (n) => strings.dupesFinished(n, '5 KB'),
  groupsFound: (n) => strings.dupesResultSummary(n, 4, '5 KB'),
  copiesFound: (n) => strings.dupesResultSummary(2, n, '5 KB'),
  skipped: strings.dupesSkippedNotice,
  cores: strings.overviewCpuCores,
};

describe('texts that count', () => {
  it.each(Object.entries(counting))('%s: one thing is one, and more are more', (_, text) => {
    const [, one] = /\b1 (\w+)/.exec(text(1)) ?? [];
    const [, many] = /\b1,234 (\w+)/.exec(text(1234)) ?? [];
    expect(one).toMatch(/[^s]$/);
    expect(many).toBe(`${one}s`);
  });

  it('agrees in the rest of the sentence', () => {
    expect(strings.manyHoldMore(1)).toMatch(/^1 item holds .* It is moved whole:$/);
    expect(strings.manyHoldMore(2)).toMatch(/^2 items hold .* They are moved whole:$/);
    expect(strings.discardCopiesLeft(1)).toContain('it has to be compared');
    expect(strings.discardMissing(2)).toContain('2 items are not');
    expect(strings.noCopyLeft(1)).toBe('No copy would be left of this file:');
    expect(strings.noCopyLeft(3)).toBe('No copy would be left of these 3 files:');
    expect(strings.historyDeleteBody(1)).toContain('of its only scan');
    expect(strings.historyDeleteBody(3)).toContain('of all 3 scans');
  });

  it('says how many are left only when there are more than come next', () => {
    expect(strings.showMoreRows(50, 1234)).toBe('Show 50 more (1,234 remaining)');
    expect(strings.showMoreRows(7, 7)).toBe('Show 7 more');
  });

  it('shortens the number of files of a running scan', () => {
    expect(strings.filesSoFar(1)).toBe('1 file');
    expect(strings.filesSoFar(1234)).toBe('1.2K files');
  });

  it('says what a folder holds, but not what it does not', () => {
    expect(strings.confirmTrashFolderContents(3, 0)).toBe('Contains 3 files.');
    expect(strings.confirmTrashFolderContents(1, 1)).toBe('Contains 1 file and 1 folder.');
    expect(strings.confirmTrashFolderContents(0, 2)).toBe('Contains 2 folders.');
    expect(strings.confirmTrashFolderContents(0, 0)).toBe('Contains 0 files.');
  });
});
