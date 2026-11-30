import { useEffect, useState } from 'react';
import { folderBreakdown, searchFiles, type Breakdown, type FileFilter, type SearchResults } from '../api';
import { presetFilter, SEARCH_PRESET_IDS, type SearchPresetId } from '../searchPresets';
import { useAppStore } from '../store';

interface RequestResult {
  generation: number;
  filter: FileFilter;
  results?: SearchResults;
  error?: string;
}

interface PresetStat {
  total: number;
  bytes: number;
}

export function useFileSearch(scanId: number, active: boolean, filter: FileFilter) {
  const [response, setResponse] = useState<RequestResult | null>(null);
  const generation = useAppStore((s) => s.generation);
  const current = response?.filter === filter && response.generation === generation ? response : null;

  useEffect(() => {
    if (!active || current) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      searchFiles(scanId, filter).then(
        (results) => { if (alive) setResponse({ generation, filter, results }); },
        (error: unknown) => { if (alive) setResponse({ generation, filter, error: String(error) }); },
      );
    }, 150);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [active, current, filter, scanId, generation]);

  const rootId = useAppStore((s) => s.rootId);
  const scopeId = filter.under ?? rootId;

  // File-type breakdown for the current scan/folder scope (used for dot badges and hiding 0-count types).
  const [counts, setCounts] = useState<{ key: string; breakdown: Breakdown } | null>(null);
  const countKey = `${scanId}:${scopeId}:${generation}`;
  useEffect(() => {
    if (!active || scopeId === null || counts?.key === countKey) return;
    let alive = true;
    void folderBreakdown(scanId, scopeId, 1).then((breakdown) => {
      if (alive) setCounts({ key: countKey, breakdown });
    }).catch(() => {});
    return () => { alive = false; };
  }, [active, counts, countKey, scanId, scopeId]);
  const breakdown = counts?.key === countKey ? counts.breakdown : null;

  // Reclaimable space per quick-search preset in the current scope.
  const presetKey = `${scanId}:${filter.under ?? ''}:${generation}`;
  const [presetStats, setPresetStats] = useState<{
    key: string;
    byId: Partial<Record<SearchPresetId, PresetStat>>;
  } | null>(null);
  useEffect(() => {
    if (!active || presetStats?.key === presetKey) return;
    let alive = true;
    void Promise.all(
      SEARCH_PRESET_IDS.map(async (id) => {
        const next = presetFilter(id);
        const res = await searchFiles(scanId, {
          name: '',
          extension: '',
          min_size: next.min_size,
          under: filter.under,
          kind: next.kind,
          names: next.names,
          extensions: next.extensions,
        });
        return [id, { total: res.total, bytes: res.total_bytes }] as const;
      }),
    )
      .then((entries) => {
        if (alive) {
          setPresetStats({ key: presetKey, byId: Object.fromEntries(entries) });
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [active, presetStats, presetKey, scanId, filter.under]);
  const currentPresetStats = presetStats?.key === presetKey ? presetStats.byId : null;

  return { current, breakdown, currentPresetStats };
}
