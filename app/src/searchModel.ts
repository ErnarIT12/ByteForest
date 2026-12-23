/** What the Largest files screen looks for: pure helpers without UI or IPC. */
import type { FileCategory, FileFilter, SearchKind, SearchResults, SearchSort } from './api';
import { formatBytes, formatInt } from './format';
import { strings } from './strings';

/** Folders that many projects have, and the names they go by. */
export const FOLDER_KINDS = {
  caches: ['.cache', '__pycache__', '.pytest_cache'],
  node_modules: ['node_modules'],
  target: ['target'],
  venv: ['.venv', 'venv'],
} as const satisfies Record<string, readonly string[]>;
export type FolderKind = keyof typeof FOLDER_KINDS;
export const FOLDER_KIND_IDS = Object.keys(FOLDER_KINDS) as FolderKind[];

/** The folder a search is limited to, in the scan it belongs to. */
export interface SearchScope {
  scanId: number;
  id: number;
  name: string;
}

/** The filters. Those of files and of folders are kept apart, so neither loses its own. */
export interface SearchFilters {
  kind: SearchKind;
  name: string;
  minSize: number;
  /** Days without a change; 0 for any age. */
  unchangedDays: number;
  /** Files only, without the dot. */
  extension: string;
  /** Files only. */
  category: FileCategory | '';
  /** Folders only. */
  folders: FolderKind | '';
  scope: SearchScope | null;
}

export const NO_FILTERS: SearchFilters = {
  kind: 'files',
  name: '',
  minSize: 0,
  unchangedDays: 0,
  extension: '',
  category: '',
  folders: '',
  scope: null,
};

const MB = 1024 ** 2;

export const MIN_SIZES: readonly { value: number; label: string }[] = [
  { value: 0, label: strings.searchAnySize },
  { value: 10 * MB, label: '10 MB+' },
  { value: 100 * MB, label: '100 MB+' },
  { value: 1024 * MB, label: '1 GB+' },
  { value: 10 * 1024 * MB, label: '10 GB+' },
];

/** In days. */
export const AGES: readonly { value: number; label: string }[] = [
  { value: 0, label: strings.searchAnyAge },
  { value: 182, label: strings.searchUnchanged('6 months') },
  { value: 365, label: strings.searchUnchanged('1 year') },
  { value: 730, label: strings.searchUnchanged('2 years') },
  { value: 1826, label: strings.searchUnchanged('5 years') },
];

/** The folder that a search in the scan `scanId` is limited to, or null. */
export const scopeIn = ({ scope }: SearchFilters, scanId: number): SearchScope | null =>
  (scope?.scanId === scanId ? scope : null);

/** The request for `filters` in the result `scanId`. */
export function filterOf(filters: SearchFilters, sort: SearchSort, scanId: number): FileFilter {
  const { kind, name, extension, category, folders, minSize, unchangedDays } = filters;
  const files = kind === 'files';
  const scope = scopeIn(filters, scanId);
  return {
    kind,
    name,
    extension: files ? extension : '',
    min_size: minSize,
    sort,
    ...(files && category && { category }),
    ...(!files && folders && { names: [...FOLDER_KINDS[folders]] }),
    ...(unchangedDays > 0 && { unchanged_days: unchangedDays }),
    ...(scope && { under: scope.id }),
  };
}

/** Whether something is filtered out, apart from the folder that the search is limited to. */
export function hasFilters(filters: SearchFilters): boolean {
  const own = filters.kind === 'files' ? filters.extension || filters.category : filters.folders;
  return Boolean(filters.name || own) || filters.minSize > 0 || filters.unchangedDays > 0;
}

export type SortColumn = 'name' | 'modified' | 'size';

/** The orders of every column. The first one is the more useful one in a cleanup. */
const ORDERS: Record<SortColumn, readonly [SearchSort, SearchSort]> = {
  name: ['name_asc', 'name_desc'],
  modified: ['modified_asc', 'modified_desc'],
  size: ['size_desc', 'size_asc'],
};

/** The order after a click on the heading of `column`. */
export function nextSort(column: SortColumn, sort: SearchSort): SearchSort {
  const [first, other] = ORDERS[column];
  return sort === first ? other : first;
}

/** How `column` is sorted, for `aria-sort`; undefined when another one is. */
export function sortDirection(
  column: SortColumn,
  sort: SearchSort,
): 'ascending' | 'descending' | undefined {
  if (!ORDERS[column].includes(sort)) return undefined;
  return sort.endsWith('_asc') ? 'ascending' : 'descending';
}

/**
 * The options worth showing for how much there is of each: `sizes` is null while that is not
 * known yet and has no entry for what could not be found out.
 */
export function shownOptions<T extends string>(
  all: readonly T[],
  chosen: T | '',
  sizes: Partial<Record<T, number>> | null,
): T[] {
  return all.filter((id) => id === chosen || (sizes !== null && sizes[id] !== 0));
}

/** What was found, in a line: how many, how large, and what comes first. */
export function summaryText({ total, total_bytes }: SearchResults, folders: boolean, sort: SearchSort): string {
  if (total === 0) return strings.searchNone(folders);
  const count = strings.searchCount(formatInt(total), folders, total === 1);
  return `${count} · ${formatBytes(total_bytes)} · ${strings.searchOrder[sort]}`;
}
