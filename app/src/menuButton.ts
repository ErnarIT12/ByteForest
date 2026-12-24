/** Menus: where the one of a button goes, and what closes it again. */

const GAP = 4;

/** What was pressed when the last menu closed, until that press is over. */
let pressed: Node | null = null;

/** Says that a press on `target`, outside the open menu, has closed it. */
export function menuClosedOn(target: Node): void {
  pressed = target;
  // The click follows right after the pointer goes up.
  const over = () => window.setTimeout(() => {
    pressed = null;
  });
  window.addEventListener('pointerup', over, { once: true });
  window.addEventListener('pointercancel', over, { once: true });
}

/**
 * Calls `close` for what the user does outside of `menu`, until the returned function is called.
 * A list that scrolls is no reason: the tree goes to an item that a right click on the map has
 * just selected, and that may take until after the menu is open.
 */
export function closeOutside(menu: () => Node | null, close: () => void): () => void {
  const over = new AbortController();
  const { signal } = over;
  window.addEventListener('pointerdown', ({ target }) => {
    if (menu()?.contains(target as Node)) return;
    menuClosedOn(target as Node);
    close();
  }, { capture: true, signal });
  window.addEventListener('wheel', close, { capture: true, passive: true, signal });
  window.addEventListener('resize', close, { signal });
  window.addEventListener('blur', close, { signal });
  return () => over.abort();
}

/** Where the menu of `button` opens, or null when this click ends the press that closed it. */
export function menuBeside(button: Element): { x: number; y: number; above: number } | null {
  if (pressed !== null && button.contains(pressed)) return null;
  const { left, top, bottom } = button.getBoundingClientRect();
  return { x: left, y: bottom + GAP, above: top - GAP };
}
