/** Reading key presses for shortcuts. */

/** True when keyboard focus is inside a text-entry or form control. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { isContentEditable?: boolean; tagName?: string };
  return (
    Boolean(el.isContentEditable) ||
    (typeof el.tagName === 'string' && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName.toUpperCase()))
  );
}

/**
 * The Latin letter of a key press, in lower case. Layouts without Latin letters, such as
 * Russian, type others in their place; there the position of the key says which one is meant.
 */
export function pressedLetter({ key, code = '' }: { key: string; code?: string }): string | null {
  if (/^[a-z]$/i.test(key)) return key.toLowerCase();
  const isLetter = key.length === 1 && key.toLowerCase() !== key.toUpperCase();
  const place = /^Key([A-Z])$/.exec(code);
  return place && (isLetter || key.charCodeAt(0) > 127) ? place[1].toLowerCase() : null;
}
