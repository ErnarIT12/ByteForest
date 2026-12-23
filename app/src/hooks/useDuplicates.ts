import { useEffect, useMemo, useState } from 'react';
import {
  duplicateCandidates,
  getCachedDuplicates,
  type DuplicateCandidatesInfo,
  type DuplicateFilter,
  type DuplicateGroup,
  type DuplicateResult,
} from '../api';
import { useDiscardPile } from '../discardPile';
import { DUPES_PAGE_SIZE, planAutoSelect, type KeepRule } from '../dupesModel';
import { useDupesSearch } from '../dupesSearch';
import { useAppStore } from '../store';
import { useIncludeHiddenDefault } from './useSettings';

/** What the back end knows for the filters `key` stands for. */
interface Answer {
  key: string;
  info?: DuplicateCandidatesInfo;
  /** Null until a search with these filters has finished. */
  result?: DuplicateResult | null;
  error?: string;
}

/**
 * What `DuplicatesView` shows for the scan `scanId`: the estimate for the current filters and
 * the groups the last search with them found, page by page. The filters and the running search
 * live in `dupesSearch.ts`.
 */
export function useDuplicates(scanId: number) {
  const isLive = useAppStore((s) => s.resultSource.kind === 'live');
  const scanning = useAppStore((s) => s.scanning);
  const generation = useAppStore((s) => s.generation);
  const search = useDupesSearch();
  const { name, minSize, category, job, found } = search;
  const includeHiddenDefault = useIncludeHiddenDefault();
  const includeHidden = search.includeHidden ?? includeHiddenDefault;
  const scope = search.scope?.scanId === scanId ? search.scope : null;
  const under = scope?.id;

  const [answer, setAnswer] = useState<Answer | null>(null);
  const [page, setPage] = useState({ key: '', count: DUPES_PAGE_SIZE });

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
  // Stays while the same question is asked again, after a search or a removal.
  const shown = answer?.key === key ? answer : null;
  const result = shown?.result ?? null;

  useEffect(() => {
    if (!isLive) return;
    let alive = true;
    const delay = name.length > 0 ? 180 : 0;
    const timer = window.setTimeout(() => {
      Promise.all([duplicateCandidates(scanId, filter), getCachedDuplicates(scanId, filter)]).then(
        ([info, cached]) => {
          if (alive) setAnswer({ key, info, result: cached });
        },
        (error: unknown) => {
          if (alive) setAnswer({ key, error: String(error) });
        },
      );
    }, delay);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [isLive, scanId, filter, key, generation, found, name]);

  const start = () => {
    if (!isLive || scanning) return;
    setPage({ key, count: DUPES_PAGE_SIZE });
    void search.start(scanId, filter);
  };

  const applyKeepRule = (rule: KeepRule, groups: readonly DuplicateGroup[]) => {
    if (!isLive || useDiscardPile.getState().busy) return;
    const { keepIds, queueIds } = planAutoSelect(groups, rule);
    useDiscardPile.getState().updateBatch(queueIds, keepIds);
  };

  const visibleCount = page.key === key ? page.count : DUPES_PAGE_SIZE;
  const visibleGroups = useMemo(
    () => (result ? result.groups.slice(0, visibleCount) : []),
    [result, visibleCount],
  );
  const remainingGroups = result ? Math.max(0, result.groups.length - visibleCount) : 0;

  return {
    isLive,
    scanning,
    name,
    minSize,
    category,
    includeHidden,
    scope,
    change: search.change,
    estimate: shown?.info,
    estimated: shown !== null,
    result,
    visibleGroups,
    remainingGroups,
    nextBatchSize: Math.min(DUPES_PAGE_SIZE, remainingGroups),
    showMore: () => setPage({ key, count: visibleCount + DUPES_PAGE_SIZE }),
    job,
    canStart: !job && !scanning && shown?.info?.files !== 0,
    error: search.error ?? shown?.error ?? null,
    start,
    cancel: search.cancel,
    applyKeepRule,
  };
}
