import { useEffect, useRef } from 'react';
import { useFileSearch } from '../fileSearch';
import { filterOf, scopeIn } from '../searchModel';
import { useAppStore } from '../store';

/** Pause in typing before the search starts. */
const TYPING_MS = 150;

/** What was found in the result `scanId`; searched again after every change of it or the filters. */
export function useSearchResults(scanId: number) {
  const generation = useAppStore((s) => s.generation);
  const filter = useFileSearch((s) => JSON.stringify(filterOf(s, s.sort, scanId)));
  const typed = useFileSearch((s) => `${s.name}\n${s.extension}`);
  const kind = useFileSearch((s) => s.kind);
  const folder = useFileSearch((s) => scopeIn(s, scanId)?.id);
  const typedBefore = useRef(typed);

  useEffect(() => {
    const search = () => useFileSearch.getState().load(scanId, generation);
    const typing = typedBefore.current !== typed;
    typedBefore.current = typed;
    if (!typing) {
      search();
      return;
    }
    const timer = window.setTimeout(search, TYPING_MS);
    return () => window.clearTimeout(timer);
  }, [scanId, generation, filter, typed]);

  useEffect(
    () => useFileSearch.getState().loadSizes(scanId, generation),
    [scanId, generation, kind, folder],
  );

  // The numbers of another scan stand for other files.
  const found = useFileSearch((s) => (s.scanId === scanId ? s.found : null));
  const error = useFileSearch((s) => s.error);
  return { found, error };
}
