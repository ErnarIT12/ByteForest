import { useEffect, useState } from 'react';
import { nodeDetails, type NodeDetails } from '../api';
import { messageOf } from '../problems';
import { useAppStore } from '../store';

interface Answer {
  /** What it is the answer to. */
  key: string;
  details: NodeDetails | null;
  error: string | null;
}

/**
 * Details of what is selected, or else of the open folder. Until those of another item arrive
 * the last ones stay and are `stale`, so that nothing blinks while the selection moves through
 * a list.
 */
export function useNodeDetails(scanId: number): Omit<Answer, 'key'> & { stale: boolean } {
  const id = useAppStore((s) => s.selectedId ?? s.focusId ?? s.rootId);
  const generation = useAppStore((s) => s.generation);
  const key = `${scanId}:${id}:${generation}`;
  const [answer, setAnswer] = useState<Answer | null>(null);

  useEffect(() => {
    if (id === null) return;
    let alive = true;
    const settle = (details: NodeDetails | null, error: string | null) => {
      if (alive) setAnswer({ key, details, error });
    };
    nodeDetails(scanId, id).then((details) => settle(details, null), (error: unknown) => settle(null, messageOf(error)));
    return () => {
      alive = false;
    };
  }, [scanId, id, key]);

  return { details: answer?.details ?? null, error: answer?.error ?? null, stale: answer?.key !== key };
}
