import { useEffect, useState } from 'react';

export interface FontSetLike {
  ready: Promise<unknown>;
  addEventListener?: (type: string, listener: EventListener) => void;
  removeEventListener?: (type: string, listener: EventListener) => void;
}

/** Subscribes to font load completion so Canvas 2D views repaint once bundled fonts arrive. */
export function subscribeCanvasFonts(fonts: FontSetLike | undefined, onReady: () => void): () => void {
  if (!fonts) return () => {};
  let alive = true;
  const bump = () => {
    if (alive) onReady();
  };
  void fonts.ready.then(bump).catch(() => {});
  fonts.addEventListener?.('loadingdone', bump);
  return () => {
    alive = false;
    fonts.removeEventListener?.('loadingdone', bump);
  };
}

/**
 * Increments when `document.fonts` finishes loading web fonts so Canvas 2D views repaint
 * with Geist / Geist Mono instead of keeping an early fallback font.
 */
export function useCanvasFontsReady(): number {
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    return subscribeCanvasFonts(fonts, () => setGeneration((n) => n + 1));
  }, []);

  return generation;
}
