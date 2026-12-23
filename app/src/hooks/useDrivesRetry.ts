import { useState } from 'react';
import { refreshDrives } from '../drives';
import { useAppStore } from '../store';

export interface DrivesRetry {
  /** Why there is no list of drives; null if there is one or it is still being read. */
  problem: string | null;
  asking: boolean;
  retry(): void;
}

/** Drives that could not be read, and the way to ask for them again. */
export function useDrivesRetry(): DrivesRetry {
  const problem = useAppStore((s) => s.drivesError);
  const [asking, setAsking] = useState(false);
  const retry = () => {
    if (asking) return;
    setAsking(true);
    void refreshDrives().finally(() => setAsking(false));
  };
  return { problem, asking, retry };
}
