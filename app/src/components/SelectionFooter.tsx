import { useDiscardPile } from '../discardPile';
import { formatBytes, formatInt } from '../format';
import { useAppStore } from '../store';
import { strings } from '../strings';

/** How much is selected for cleanup, with the way to it. Nothing while nothing is. */
export function SelectionFooter() {
  const count = useDiscardPile((s) => s.ids.length);
  const bytes = useDiscardPile((s) => s.summary?.bytes ?? null);
  if (count === 0) return null;
  return (
    <footer className="selection-bar">
      <span>{strings.selectionCount(formatInt(count), bytes === null ? null : formatBytes(bytes))}</span>
      <button type="button" className="btn primary"
        onClick={() => useAppStore.setState({ resultView: 'cleanup' })}>
        {strings.reviewSelection}
      </button>
    </footer>
  );
}
