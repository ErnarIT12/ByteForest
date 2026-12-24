import { useEffect, useRef } from 'react';

/**
 * Moves the focus to the heading of what `shown` names when that changes, if what had the focus
 * went away with the view before. Otherwise the next Tab would start at the top of the window,
 * and a screen reader would not say that there is something else on the screen.
 */
export function useViewFocus(shown: string): void {
  const last = useRef(shown);
  useEffect(() => {
    if (last.current === shown) return;
    last.current = shown;
    if (document.activeElement !== document.body) return;
    const start = document.querySelector<HTMLElement>('h1') ?? document.querySelector('main');
    start?.setAttribute('tabindex', '-1');
    start?.focus({ preventScroll: true });
  }, [shown]);
}
