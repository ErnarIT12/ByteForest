/** Buttons that open a menu: where it goes, and which press closes it again. */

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

/** Where the menu of `button` opens, or null when this click ends the press that closed it. */
export function menuBeside(button: Element): { x: number; y: number; above: number } | null {
  if (pressed !== null && button.contains(pressed)) return null;
  const { left, top, bottom } = button.getBoundingClientRect();
  return { x: left, y: bottom + GAP, above: top - GAP };
}
