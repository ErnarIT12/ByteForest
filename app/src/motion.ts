/** Before anything else hears of it, and without holding up the wheel. */
const FIRST = { capture: true, passive: true };

/**
 * Marks the page while the keyboard was used last: what it asks for is there at once, see
 * `--ease-ui` in `styles.css`. The pointer has to press or turn something to take over, because
 * rows also move below one that lies still.
 */
export function watchLastInput(): () => void {
  const root = document.documentElement;
  const keyboard = () => { root.toggleAttribute('data-keyboard', true); };
  const pointer = () => { root.toggleAttribute('data-keyboard', false); };
  window.addEventListener('keydown', keyboard, FIRST);
  window.addEventListener('pointerdown', pointer, FIRST);
  window.addEventListener('wheel', pointer, FIRST);
  return () => {
    window.removeEventListener('keydown', keyboard, FIRST);
    window.removeEventListener('pointerdown', pointer, FIRST);
    window.removeEventListener('wheel', pointer, FIRST);
  };
}

/** Milliseconds that a movement or a fade takes now; 0 when it is not to be seen. */
export function motionMs(token: '--ease-ui' | '--ease-fade'): number {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue(token)) || 0;
}
