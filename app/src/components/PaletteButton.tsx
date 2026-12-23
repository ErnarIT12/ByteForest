import { useShortcutHint } from '../hooks/useShortcutHint';
import { chordText } from '../keys';
import { usePalette } from '../paletteModel';
import { shortcut } from '../shortcuts';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { Icon, Search } from './Icon';

/** Opens the command palette, and shows its shortcut where there is room for it. */
export function PaletteButton() {
  const isMac = useAppStore((s) => s.isMac);
  const hint = useShortcutHint('palette');
  const { windows, mac } = shortcut('palette');
  return (
    <button type="button" className="btn palette-button" aria-label={strings.paletteOpen}
      aria-haspopup="dialog" onClick={() => usePalette.setState({ open: true })} {...hint}>
      <Icon icon={Search} />
      <span>{strings.paletteOpen}</span>
      <kbd>{chordText((isMac ? mac : windows)[0], isMac)}</kbd>
    </button>
  );
}
