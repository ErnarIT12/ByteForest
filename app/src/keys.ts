/** Reading key presses for shortcuts, and writing them down. */
import { strings } from './strings';

/** Kinds of input in which nothing is typed. */
const NOT_TYPED = ['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit'];

/** Whether `target` is a field for text. */
export function isTextField(target: EventTarget | null): boolean {
  const element = target as { tagName?: string; type?: string } | null;
  const tag = element?.tagName?.toUpperCase();
  return tag === 'TEXTAREA' || (tag === 'INPUT' && !NOT_TYPED.includes(element?.type ?? ''));
}

/** Whether keys pressed on `target` are text or pick a choice. */
export function isTypingTarget(target: EventTarget | null): boolean {
  const element = target as { tagName?: string; isContentEditable?: boolean } | null;
  return (
    isTextField(target) ||
    element?.tagName?.toUpperCase() === 'SELECT' ||
    element?.isContentEditable === true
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

/** A key and the ones held down with it. */
export interface Chord {
  /** As in `KeyboardEvent.key`; letters in lower case. */
  key: string;
  /** Ctrl, or Cmd on a Mac. */
  mod?: boolean;
  alt?: boolean;
  shift?: boolean;
}

/** Where the signs used in shortcuts are on a keyboard with Latin letters. */
const PLACES: Record<string, string> = { '[': 'BracketLeft', ']': 'BracketRight', ',': 'Comma', '/': 'Slash' };

type Press = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;

/** Whether `event` is `chord`, on any keyboard layout and with no other key held down. */
export function isPressed(event: Press, chord: Chord, isMac: boolean): boolean {
  const { mod = false, alt = false, shift = false, key } = chord;
  if (event.ctrlKey !== (mod && !isMac) || event.metaKey !== (mod && isMac) || event.altKey !== alt) return false;
  if (key.length > 1 || key === ' ') return event.key === key && event.shiftKey === shift;
  if (/[a-z]/.test(key)) return pressedLetter(event) === key && event.shiftKey === shift;
  // Some layouts need Shift for this digit or sign, others have it in another place.
  if (event.key === key) return true;
  const place = PLACES[key] ? event.key.charCodeAt(0) > 127 && PLACES[key] : `Digit${key}`;
  return event.code === place && event.shiftKey === shift;
}

/** `chord` as it is written on the system: "Ctrl+Q" or "⌘Q". */
export function chordText({ key, mod, alt, shift }: Chord, isMac: boolean): string {
  const names: Record<string, string> = isMac ? { ...strings.keyNames, ...strings.macKeyNames } : strings.keyNames;
  const name = names[key] ?? key.toUpperCase();
  if (isMac) return `${alt ? '⌥' : ''}${shift ? '⇧' : ''}${mod ? '⌘' : ''}${name}`;
  return [mod && 'Ctrl', alt && 'Alt', shift && 'Shift', name].filter(Boolean).join('+');
}

/** The value of `aria-keyshortcuts` for `chords`. */
export function ariaKeys(chords: readonly Chord[], isMac: boolean): string {
  return chords
    .map(({ key, mod, alt, shift }) =>
      [mod && (isMac ? 'Meta' : 'Control'), alt && 'Alt', shift && 'Shift', key === ' ' ? 'Space' : key.length === 1 ? key.toUpperCase() : key]
        .filter(Boolean)
        .join('+'))
    .join(' ');
}
