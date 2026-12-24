/**
 * The folder tree of one result: what of it is loaded and open, what its list has to bring into
 * view and how far that was scrolled. It lives as long as the result does. The list on the screen
 * goes with every visit to another view, and finds everything as it was when it comes back.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';
import { getChildren, type NodeView } from './api';
import { useAppStore, type Crumb, type RevealRequest, type TreeInvalidation } from './store';
import { MAX_REVEAL_PAGES, PAGE_SIZE, TreeModel, type Row } from './treeModel';

interface Shown {
  rows: Row[];
  /** An item to bring into view, at once or as soon as its row is there. */
  target: number | null;
}

export interface FolderTree {
  model: TreeModel;
  shown: StoreApi<Shown>;
  /** Loads what is missing and keeps up with the app until the returned function is called. */
  follow(): () => void;
  /** Fetches the next page of `id`'s children (deduplicated). */
  loadMore(id: number): Promise<void>;
  /** The same because someone asked for it, so also after it has failed. */
  requestMore(id: number): void;
  setExpanded(id: number, expanded: boolean): void;
  /** Loads what is missing at the end of the visible rows. */
  loadEnd(cancelled: () => boolean): Promise<void>;
  /** Root..id as breadcrumbs, or null if `id` is not loaded. */
  crumbsOf(id: number): Crumb[] | null;
  /** Asks the list to bring `id` into view. This wish replaces the ones before. */
  bringIntoView(id: number): void;
  /** The list has done so. */
  reached(): void;
  /** How many rows are above what the list shows, with the part of one that is cut off. */
  rowsAbove(): number;
  noteRowsAbove(rows: number): void;
}

export function createFolderTree(root: NodeView, scanId: number): FolderTree {
  const model = new TreeModel(root);
  model.get(root.id)!.expanded = true;
  const shown = createStore<Shown>(() => ({ rows: model.rows(), target: null }));
  const refresh = () => shown.setState({ rows: model.rows() });
  const inflight = new Map<number, Promise<void>>();
  const page = (id: number, offset: number) => getChildren(id, 'SizeDesc', offset, PAGE_SIZE, scanId);

  const loadMore = (id: number): Promise<void> => {
    const entry = model.get(id);
    if (!entry || entry.complete || entry.failed) return Promise.resolve();
    const running = inflight.get(id);
    if (running) return running;
    entry.loading = true;
    const offset = entry.children.length;
    const p = page(id, offset)
      .then(
        (nodes) => {
          model.addPage(id, offset, nodes);
        },
        () => {
          entry.failed = true;
        },
      )
      .finally(() => {
        entry.loading = false;
        inflight.delete(id);
        refresh();
      });
    inflight.set(id, p);
    return p;
  };

  /**
   * Expands every node on `path` (root first), loading pages until each next node is loaded.
   * Resolves to false when the last node could not be loaded (see `TreeModel.reveal`).
   */
  const revealPath = ({ path, positions }: RevealRequest, cancelled: () => boolean) => {
    const loadLocated = positions && (async (id: number, step: number) => {
      const position = positions[step];
      if (position === null || position === undefined) return;
      const offset = Math.floor(position / PAGE_SIZE) * PAGE_SIZE;
      try {
        const nodes = await page(id, offset);
        if (!cancelled()) {
          model.addLocatedPage(id, offset, nodes);
          refresh();
        }
      } catch {
        // A replacement scan or a failed page cannot reveal this node.
      }
    });
    return model.reveal(path, loadMore, refresh, MAX_REVEAL_PAGES, cancelled, loadLocated);
  };

  /** Counts the wishes to see an item. One that still loads gives way to the next. */
  let wishes = 0;
  const reveal = async (request: RevealRequest) => {
    const wish = (wishes += 1);
    const found = await revealPath(request, () => wish !== wishes);
    if (wish === wishes) shown.setState({ target: found ? request.path[request.path.length - 1] : null });
  };

  /** Counts the removals. What one still reads again gives way to the next, which makes up for it. */
  let removals = 0;
  let unfinished = false;
  const readAgain = async (gone: TreeInvalidation) => {
    const removal = (removals += 1);
    const alive = () => removal === removals;
    // The sizes change on the way to one removed item; without it, or for many, anywhere.
    const way = gone.all || unfinished ? null : model.pathTo(gone.parentId);
    unfinished = true;
    const readable = await readFoldersAgain(model, way, page, alive, inflight);
    if (!alive()) return;
    unfinished = false;
    refresh();
    // Only the scanned folder itself is left then.
    if (!readable) void loadMore(model.rootId);
  };

  /**
   * Starting or stopping a snapshot comparison only changes the `diff` of the rows: refetches the
   * loaded pages in place, so that expansion and selection survive.
   */
  let comparisons = 0;
  const compareAgain = async () => {
    const comparison = (comparisons += 1);
    const alive = () => comparison === comparisons;
    await Promise.all(inflight.values());
    if (!alive()) return;
    await model.refreshViews(page, alive);
    if (alive()) refresh();
  };

  let above = 0;

  return {
    model,
    shown,
    loadMore,
    follow: () => {
      void loadMore(model.rootId);
      const { reveal: asked } = useAppStore.getState();
      if (asked) void reveal(asked);
      const stop = useAppStore.subscribe((now, before) => {
        if (now.resultScanId !== scanId) return;
        if (now.reveal && now.reveal !== before.reveal) void reveal(now.reveal);
        if (now.invalidation && now.invalidation !== before.invalidation) void readAgain(now.invalidation);
        if (now.baselineSeq !== before.baselineSeq) void compareAgain();
      });
      return () => {
        stop();
        wishes += 1;
        removals += 1;
        comparisons += 1;
      };
    },
    requestMore: (id) => {
      const entry = model.get(id);
      if (entry?.failed) {
        entry.failed = false;
        refresh();
      }
      void loadMore(id);
    },
    setExpanded: (id, expanded) => {
      const entry = model.get(id);
      if (!entry || !model.canExpand(id) || entry.expanded === expanded) return;
      entry.expanded = expanded;
      refresh();
      if (expanded && entry.children.length === 0) void loadMore(id);
    },
    loadEnd: (cancelled) => model.loadEnd(loadMore, cancelled),
    crumbsOf: (id) => {
      const path = model.pathTo(id);
      return path && path.map((p) => ({ id: p, name: model.get(p)!.node.name }));
    },
    bringIntoView: (id) => {
      wishes += 1;
      shown.setState({ target: id });
    },
    reached: () => shown.setState({ target: null }),
    rowsAbove: () => above,
    noteRowsAbove: (rows) => {
      above = rows;
    },
  };
}

type ReadPage = (id: number, offset: number) => Promise<NodeView[]>;

/** Reads the first `loaded` children of `id` again, and whether these are all. */
async function readChildren(id: number, loaded: number, page: ReadPage) {
  const nodes: NodeView[] = [];
  while (nodes.length < loaded) {
    const next = await page(id, nodes.length);
    nodes.push(...next);
    if (next.length < PAGE_SIZE) return { nodes, complete: true };
  }
  return { nodes, complete: false };
}

/**
 * Reads the loaded children of `folders` again, or of every folder that has any, and keeps what
 * is open of the items that are still there. All pages are fetched first; they are then applied
 * from the root down, past folders that vanished with a removed parent. Returns false when the
 * model had to be reset because a folder that still exists could not be read.
 */
async function readFoldersAgain(
  model: TreeModel,
  folders: number[] | null,
  page: ReadPage,
  alive: () => boolean,
  inflight: Map<number, Promise<void>>,
): Promise<boolean> {
  const root = useAppStore.getState().root;
  if (!root) return true;
  await Promise.all(inflight.values());
  if (!alive()) return true;
  model.setNode(root);
  const jobs = model.loadedFolders().filter(({ id }) => !folders || folders.includes(id));
  const fetched = new Map<number, Awaited<ReturnType<typeof readChildren>> | null>();
  let next = 0;
  const worker = async () => {
    while (alive() && next < jobs.length) {
      const { id, loaded } = jobs[next++];
      fetched.set(id, await readChildren(id, loaded, page).catch(() => null));
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, worker));
  if (!alive()) return true;
  for (const { id } of jobs) {
    // Dropped together with a removed ancestor: nothing to update.
    if (!model.get(id)) continue;
    const result = fetched.get(id);
    if (!result) {
      model.resetPages(root);
      return false;
    }
    model.replaceChildren(id, result.nodes, result.complete);
  }
  return true;
}
