import { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  duplicateCandidates,
  getCachedDuplicates,
  type DuplicateCandidatesInfo,
  type DuplicateFilter,
  type DuplicateGroup,
  type DuplicateResult,
} from '../api';
import { useDiscardPile } from '../discardPile';
import { oldestFirst, planAutoSelect, type Keep } from '../dupesModel';
import { useDupesSearch } from '../dupesSearch';
import { messageOf } from '../problems';
import { useAppStore } from '../store';
import { useIncludeHiddenDefault } from './useSettings';

/** What the back end knows for the filters `key` stands for. */
interface Answer {
  scanId: number;
  key: string;
  info?: DuplicateCandidatesInfo;
  /** Null until a search has looked at everything these filters ask for. */
  result?: DuplicateResult | null;
  error?: string;
}

/**
 * What `DuplicatesView` shows for the scan `scanId`: the estimate for the current filters and
 * the groups that the last search found within them. The filters and the running search live in
 * `dupesSearch.ts`.
 */
export function useDuplicates(scanId: number) {
  const isLive = useAppStore((s) => s.resultSource.kind === 'live');
  const scanning = useAppStore((s) => s.scanning);
  const generation = useAppStore((s) => s.generation);
  // Without the progress of the running search, which changes all the time.
  const { running, cancelling, ...search } = useDupesSearch(useShallow(({ job, ...rest }) =>
    ({ ...rest, running: job !== null, cancelling: job?.cancelling === true })));
  const { name, minSize, category, found, keep: chosen } = search;
  const includeHiddenDefault = useIncludeHiddenDefault();
  const includeHidden = search.includeHidden ?? includeHiddenDefault;
  const scope = search.scope?.scanId === scanId ? search.scope : null;
  const under = scope?.id;

  const [answer, setAnswer] = useState<Answer | null>(null);

  const filter = useMemo<DuplicateFilter>(
    () => ({
      min_size: minSize,
      under,
      category: category || undefined,
      name,
      include_hidden: includeHidden,
    }),
    [minSize, under, category, name, includeHidden],
  );
  const key = JSON.stringify([scanId, filter]);
  // The last answer stays until the next one is there, so that the list does not come and go
  // with every letter of a name.
  const shown = answer?.scanId === scanId ? answer : null;
  const upToDate = shown?.key === key;

  useEffect(() => {
    if (!isLive) return;
    let alive = true;
    const delay = name.length > 0 ? 180 : 0;
    const timer = window.setTimeout(() => {
      Promise.all([duplicateCandidates(scanId, filter), getCachedDuplicates(scanId, filter)]).then(
        ([info, known]) => {
          const result = known && { ...known, groups: oldestFirst(known.groups) };
          if (alive) setAnswer({ scanId, key, info, result });
        },
        (error: unknown) => {
          if (alive) setAnswer({ scanId, key, error: messageOf(error) });
        },
      );
    }, delay);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [isLive, scanId, filter, key, generation, found, name]);

  return {
    isLive,
    scanning,
    name,
    minSize,
    category,
    includeHidden,
    scope,
    change: search.change,
    /** Tells one question from the next. */
    key: shown?.key ?? '',
    loading: !upToDate,
    estimate: shown?.info,
    result: shown?.result ?? null,
    running,
    cancelling,
    canStart: !running && !scanning && !(upToDate && shown.info?.files === 0),
    error: search.error ?? shown?.error ?? null,
    start: () => {
      if (isLive && !scanning) void search.start(scanId, filter);
    },
    cancel: search.cancel,
    /** What was chosen to stay last. */
    chosen,
    /** Leaves these copies of every one of `groups` and selects the others. */
    keep: (what: Keep, groups: readonly DuplicateGroup[]) => {
      if (!isLive || useDiscardPile.getState().busy) return;
      if (what === 'all') {
        useDiscardPile.getState().updateBatch([], groups.flatMap(({ copies }) => copies.map(({ id }) => id)));
        return;
      }
      useDupesSearch.setState({ keep: what });
      const { keepIds, queueIds } = planAutoSelect(groups, what);
      useDiscardPile.getState().updateBatch(queueIds, keepIds);
    },
  };
}
