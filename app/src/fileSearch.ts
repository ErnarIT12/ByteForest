/**
 * The Largest files screen: what it looks for and what was found. Kept outside the screen, so
 * that a look at a file on the map or a new scan does not cost the filters.
 */
import { create } from 'zustand';
import {
  folderBreakdown,
  searchFiles,
  type FileCategory,
  type FileFilter,
  type SearchKind,
  type SearchResults,
  type SearchSort,
} from './api';
import { messageOf } from './problems';
import {
  FOLDER_KINDS,
  FOLDER_KIND_IDS,
  NO_FILTERS,
  filterOf,
  nextSort,
  scopeIn,
  type FolderKind,
  type SearchFilters,
  type SortColumn,
} from './searchModel';
import { useAppStore } from './store';

/** Rows shown at first, and added by every "Show more". */
export const PAGE_SIZE = 100;

/** An answer, with what it lists and how: the next question can be about something else. */
export interface Found extends SearchResults {
  kind: SearchKind;
  sort: SearchSort;
}

/** How much there is of every type of file, or of every kind of folder. */
interface Sizes {
  /** What was asked last. */
  question: string;
  /** Those of the question before until there are others; null as long as there are none. */
  of: Partial<Record<FileCategory | FolderKind, number>> | null;
}

interface FileSearch extends SearchFilters {
  sort: SearchSort;
  /** The result that was searched last. */
  scanId: number | null;
  question: string;
  /** The answer to a question asked before stays until there is a new one. */
  found: Found | null;
  loading: boolean;
  error: string | null;
  /** Names the list in `found`: the same as long as only the tree changes. */
  list: string;
  /** Rows of it that are shown, and how far it is scrolled. */
  rows: number;
  top: number;
  sizes: Record<SearchKind, Sizes>;

  change(filters: Partial<SearchFilters>): void;
  /** Sorts by `column`, or the other way round when it is sorted by that already. */
  sortBy(column: SortColumn): void;
  /** Drops all filters. What is listed, where and in which order stays. */
  reset(): void;
  /** Searches the result `scanId`, once per question and `generation` of its tree. */
  load(scanId: number, generation: number): void;
  /** Finds out how much there is of what can be filtered by. */
  loadSizes(scanId: number, generation: number): void;
}

const unknown: Sizes = { question: '', of: null };

/** The bytes of every type of file in the folder `under`, or in the whole result. */
async function typeSizes(scanId: number, under: number | null): Promise<Sizes['of']> {
  const folder = under ?? useAppStore.getState().rootId;
  if (folder === null) return {};
  const { categories } = await folderBreakdown(scanId, folder, 1);
  return Object.fromEntries(categories.map(({ category, bytes }) => [category, bytes]));
}

/** The bytes of every kind of folder in the folder `under`, or in the whole result. */
async function folderSizes(scanId: number, under: number | null): Promise<Sizes['of']> {
  const everywhere = filterOf({ ...NO_FILTERS, kind: 'folders' }, 'size_desc', scanId);
  const sizes = await Promise.all(FOLDER_KIND_IDS.map(async (id) => {
    const names = [...FOLDER_KINDS[id]];
    const filter: FileFilter = { ...everywhere, names, limit: 0, ...(under !== null && { under }) };
    return [id, (await searchFiles(scanId, filter)).total_bytes];
  }));
  return Object.fromEntries(sizes);
}

export const useFileSearch = create<FileSearch>()((set, get) => {
  const ask = async (scanId: number, question: string, filter: FileFilter) => {
    const { kind, sort } = get();
    let answer: Partial<FileSearch>;
    try {
      answer = { found: { ...await searchFiles(scanId, filter), kind, sort }, error: null };
    } catch (error) {
      // Without a question the same one is asked again next time.
      answer = { found: null, error: messageOf(error), question: '' };
    }
    const now = get();
    if (now.question !== question) return;
    const list = JSON.stringify(filter);
    set({ ...answer, loading: false, list, ...(now.list !== list && { rows: PAGE_SIZE, top: 0 }) });
  };

  return {
    ...NO_FILTERS,
    sort: 'size_desc',
    scanId: null,
    question: '',
    found: null,
    loading: false,
    error: null,
    list: '',
    rows: PAGE_SIZE,
    top: 0,
    sizes: { files: unknown, folders: unknown },

    change: (filters) => set(filters),
    sortBy: (column) => set({ sort: nextSort(column, get().sort) }),
    reset: () => set({ ...NO_FILTERS, kind: get().kind, scope: get().scope }),

    load: (scanId, generation) => {
      const now = get();
      const filter = filterOf(now, now.sort, scanId);
      const question = `${scanId}:${generation}:${JSON.stringify(filter)}`;
      if (now.question === question) return;
      set({ scanId, question, loading: true, error: null, ...(now.scanId !== scanId && { found: null }) });
      void ask(scanId, question, filter);
    },

    loadSizes: (scanId, generation) => {
      const { kind, sizes } = get();
      const under = scopeIn(get(), scanId)?.id ?? null;
      const question = `${scanId}:${generation}:${under ?? ''}`;
      if (sizes[kind].question === question) return;
      const put = (of: Sizes['of']) =>
        set((s) => ({ sizes: { ...s.sizes, [kind]: { question, of } } }));
      put(sizes[kind].of);
      const wanted = kind === 'files' ? typeSizes(scanId, under) : folderSizes(scanId, under);
      void wanted.catch(() => ({})).then((of) => {
        if (get().sizes[kind].question === question) put(of);
      });
    },
  };
});

/** The id of the field for a part of the name. */
export const NAME_FIELD = 'file-name';

/** Opens the screen with the cursor in the field for the name. */
export function findFiles(): void {
  useAppStore.setState({ resultView: 'files' });
  requestAnimationFrame(() => {
    const field = document.getElementById(NAME_FIELD) as HTMLInputElement | null;
    field?.focus();
    field?.select();
  });
}

/** Opens the screen for everything that has `name` in its name. */
export function openFilesNamed(name: string, kind: SearchKind): void {
  useFileSearch.setState({ ...NO_FILTERS, kind, name, sort: 'size_desc' });
  useAppStore.setState({ resultView: 'files' });
}

/** Opens the screen for what is in `folder`, which can be the root of the scan. */
export function openFilesIn(
  folder: { id: number; name: string },
  only: Partial<Pick<SearchFilters, 'category' | 'extension'>>,
): void {
  const { resultScanId, rootId } = useAppStore.getState();
  if (resultScanId === null) return;
  const scope = folder.id === rootId ? null : { scanId: resultScanId, ...folder };
  useFileSearch.setState({ ...NO_FILTERS, ...only, scope, sort: 'size_desc' });
  useAppStore.setState({ resultView: 'files' });
}
