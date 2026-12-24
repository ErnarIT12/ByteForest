import { describe, expect, it } from 'vitest';
import { Folder } from './components/Icon';
import { entryForKey, enoughToSearch, findEntries, type PaletteEntry, type PaletteGroup } from './paletteModel';

const entry = (label: string, more: Partial<PaletteEntry> = {}): PaletteEntry =>
  ({ id: label, label, icon: Folder, run: () => {}, ...more });
const group = (title: string, ...entries: PaletteEntry[]): PaletteGroup => ({ id: title, title, entries });

const groups = [
  group('Go to', entry('Overview'), entry('Largest files'), entry('Cleanup'), entry('Settings: Cleanup', { quiet: true })),
  group('Actions', entry('Find files'), entry('Theme: Graphite', { quiet: true, words: 'dark appearance' })),
  group('Locations', entry('C: System'), entry('Résumés'), entry('Файлы')),
];
const found = (query: string) => findEntries(groups, query).map(({ title, entries }) => [title, ...entries.map(({ label }) => label)]);

describe('findEntries', () => {
  it('lists everything in its order while nothing is typed, except what has to be looked for', () => {
    expect(found('  ')).toEqual([
      ['Go to', 'Overview', 'Largest files', 'Cleanup'],
      ['Actions', 'Find files'],
      ['Locations', 'C: System', 'Résumés', 'Файлы'],
    ]);
  });

  it('puts what begins with the text before what only contains it', () => {
    expect(found('clean')).toEqual([['Go to', 'Cleanup', 'Settings: Cleanup']]);
    expect(found('fi')).toEqual([['Actions', 'Find files'], ['Go to', 'Largest files']]);
    expect(found('view')).toEqual([['Go to', 'Overview']]);
  });

  it('wants every word, in any order', () => {
    expect(found('files largest')).toEqual([['Go to', 'Largest files']]);
    expect(found('files folders')).toEqual([]);
  });

  it('does not care about case and accents, in any script', () => {
    expect(found('RESUME')).toEqual([['Locations', 'Résumés']]);
    expect(found('фай')).toEqual([['Locations', 'Файлы']]);
    expect(found('c:')).toEqual([['Locations', 'C: System']]);
  });

  it('finds an entry by its other words, from their beginning', () => {
    expect(found('dark')).toEqual([['Actions', 'Theme: Graphite']]);
    expect(found('pearance')).toEqual([]);
  });
});

describe('entryForKey', () => {
  it('goes round with the arrows and stops at the ends by the page', () => {
    expect(entryForKey('ArrowDown', 0, 3)).toBe(1);
    expect(entryForKey('ArrowDown', 2, 3)).toBe(0);
    expect(entryForKey('ArrowUp', 0, 3)).toBe(2);
    expect(entryForKey('PageDown', 1, 30)).toBe(11);
    expect(entryForKey('PageUp', 1, 30)).toBe(0);
  });

  it('leaves the other keys to the text, and all of them when there is nothing', () => {
    for (const key of ['Home', 'End', 'ArrowLeft', 'a']) expect(entryForKey(key, 1, 3)).toBeNull();
    expect(entryForKey('ArrowDown', 0, 0)).toBeNull();
  });
});

describe('enoughToSearch', () => {
  it('takes two letters, or one where a letter can be a word', () => {
    expect(['', 'a', '7', 'ab', '图'].map(enoughToSearch)).toEqual([false, false, false, true, true]);
  });
});
