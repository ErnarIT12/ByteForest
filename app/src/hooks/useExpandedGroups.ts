import { useCallback, useEffect, useState } from 'react';
import { pruneKeys, toggleKey } from '../processGroupsModel';

/**
 * Expanded group keys. Keyed by group key (not index) so the state survives polling, and
 * pruned when a group leaves the list so it returns collapsed.
 */
export function useExpandedGroups(presentKeys: readonly string[]) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const signature = presentKeys.join('\n');

  useEffect(() => {
    const keys = signature === '' ? [] : signature.split('\n');
    // eslint-disable-next-line react-hooks/set-state-in-effect -- prune stale keys after data changes
    setExpanded((prev) => pruneKeys(prev, keys));
  }, [signature]);

  const toggle = useCallback((key: string) => setExpanded((prev) => toggleKey(prev, key)), []);
  return { expanded, toggle };
}
