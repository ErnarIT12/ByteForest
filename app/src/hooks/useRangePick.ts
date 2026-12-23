import { useCallback, useEffect, useRef } from 'react';
import { rangeTo } from '../selectionModel';

/**
 * Selects one row of the list `ids`, or with Shift held all rows from the one that was
 * changed last on. `pick` has to stay the same function, and so does the one returned.
 */
export function useRangePick(
  ids: readonly number[],
  pick: (ids: readonly number[], on: boolean) => void,
): (id: number, on: boolean, extend: boolean) => void {
  const last = useRef<number | null>(null);
  const shown = useRef(ids);
  useEffect(() => {
    shown.current = ids;
  }, [ids]);
  return useCallback((id, on, extend) => {
    pick(extend ? rangeTo(shown.current, last.current, id) : [id], on);
    last.current = id;
  }, [pick]);
}
