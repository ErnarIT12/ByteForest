import { useEffect } from 'react';
import { useSuggestions } from '../cleanupSuggestions';
import { useAppStore } from '../store';

/** What could be cleaned up in the result `scanId`, looked up again after every change of it. */
export function useCleanupSuggestions(scanId: number) {
  const generation = useAppStore((s) => s.generation);
  const groups = useSuggestions((s) => s.groups);
  const error = useSuggestions((s) => s.error);
  useEffect(() => useSuggestions.getState().load(scanId, generation), [scanId, generation]);
  return { groups, error };
}
