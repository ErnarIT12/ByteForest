/** The command palette: whether it is open and how it finds things. */
import { create } from 'zustand';
import type { LucideIcon } from './components/Icon';
import type { Chord } from './keys';
import { rowForKey } from './rowKeys';

/** Whether the palette is on screen. */
export const usePalette = create<{ open: boolean }>()(() => ({ open: false }));

export interface PaletteEntry {
  /** Tells it apart from all others. */
  id: string;
  label: string;
  /** Behind the label, such as the free space of a drive. */
  detail?: string;
  /** Of a file or folder: where it lies and how large it is. */
  path?: string;
  size?: number;
  /** Other words that find it. */
  words?: string;
  icon: LucideIcon;
  /** Its shortcut in the window. */
  keys?: Chord;
  /** Takes something away. */
  danger?: boolean;
  /** Is listed only when it is looked for. */
  quiet?: boolean;
  run(): void;
}

export interface PaletteGroup {
  id: string;
  title: string;
  entries: PaletteEntry[];
}

const fold = (text: string) => text.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase();
const wordsOf = (text: string) => text.split(/[^\p{L}\p{N}]+/u);

/** How well `word` fits: the smaller, the better. Null when it does not. */
function fit(label: string, others: string, word: string): number | null {
  if (label.startsWith(word)) return 0;
  if (wordsOf(label).some((part) => part.startsWith(word))) return 1;
  if (label.includes(word)) return 2;
  return wordsOf(others).some((part) => part.startsWith(word)) ? 3 : null;
}

function rank({ label, words = '' }: PaletteEntry, query: readonly string[]): number | null {
  const [name, others] = [fold(label), fold(words)];
  let sum = 0;
  for (const word of query) {
    const how = fit(name, others, word);
    if (how === null) return null;
    sum += how;
  }
  return sum;
}

/** What has every word of `query`, the best first; without one, what need not be looked for. */
export function findEntries(groups: readonly PaletteGroup[], query: string): PaletteGroup[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return groups
      .map((group) => ({ ...group, entries: group.entries.filter(({ quiet }) => !quiet) }))
      .filter(({ entries }) => entries.length > 0);
  }
  return groups
    .map((group) => {
      const ranked = group.entries
        .flatMap((entry) => {
          const at = rank(entry, words);
          return at === null ? [] : [{ entry, at }];
        })
        .sort((a, b) => a.at - b.at);
      return { group: { ...group, entries: ranked.map(({ entry }) => entry) }, best: ranked[0]?.at };
    })
    .filter(({ best }) => best !== undefined)
    .sort((a, b) => a.best - b.best)
    .map(({ group }) => group);
}

/** The entry that `key` leads to from the entry `at` of `count`, or null; the arrows go round. */
export function entryForKey(key: string, at: number, count: number): number | null {
  if (count === 0) return null;
  if (key === 'ArrowDown') return (at + 1) % count;
  if (key === 'ArrowUp') return (at - 1 + count) % count;
  return key === 'PageDown' || key === 'PageUp' ? rowForKey(key, at, count) : null;
}

/** Whether to search the files for `text`: nearly all of them have any single Latin letter. */
export const enoughToSearch = (text: string) => text.length > 1 || text > '\u007F';
