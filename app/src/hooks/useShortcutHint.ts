import { ariaKeys, chordText } from '../keys';
import { shortcut, type ShortcutId } from '../shortcuts';
import { useAppStore } from '../store';

/** Attributes that tell the shortcut of a button: its tooltip, and the same for screen readers. */
export function useShortcutHint(id: ShortcutId) {
  const isMac = useAppStore((s) => s.isMac);
  const { label, windows, mac } = shortcut(id);
  const chords = isMac ? mac : windows;
  return {
    title: `${label} (${chordText(chords[0], isMac)})`,
    'aria-keyshortcuts': ariaKeys(chords, isMac),
  };
}
