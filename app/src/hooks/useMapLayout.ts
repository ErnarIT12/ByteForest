import { useEffect, useState } from 'react';
import { messageOf } from '../problems';
import { useAppStore } from '../store';
import type { Size } from './useDebouncedSize';

/** Asks for what is to be drawn in an area of so many pixels of the screen, `dpr` of them to one of the window. */
export type LoadLayout<T> = (width: number, height: number, dpr: number) => Promise<T>;

/**
 * What a map draws in `size`. `load` is another function when there is something else to draw, and
 * null when there is nothing. The last drawing stays until the next one is there or has failed.
 */
export function useMapLayout<T>(size: Size | null, load: LoadLayout<T> | null) {
  const generation = useAppStore((s) => s.generation);
  const [answer, setAnswer] = useState<{ generation: number; layout: T | null; failed: string | null } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!load || !size || size.w < 8 || size.h < 8) return;
    let alive = true;
    const settle = (layout: T | null, failed: string | null) => {
      if (alive) setAnswer({ generation, layout, failed });
    };
    load(Math.round(size.w * size.dpr), Math.round(size.h * size.dpr), size.dpr).then(
      (layout) => settle(layout, null),
      (error: unknown) => settle(null, messageOf(error)),
    );
    return () => { alive = false; };
  }, [load, size, generation, attempt]);

  // What belongs to a previous scan result is never shown, clicked or hovered.
  const current = answer?.generation === generation ? answer : null;
  return {
    layout: current?.layout ?? null,
    failed: current?.failed ?? null,
    retry: () => setAttempt((n) => n + 1),
  };
}
