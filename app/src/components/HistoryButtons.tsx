import { useShortcutHint } from '../hooks/useShortcutHint';
import { useNavHistory, type Direction } from '../navHistory';
import { strings } from '../strings';
import { ArrowLeft, ArrowRight, Icon, type LucideIcon } from './Icon';

/** One way through the places that were shown. At its end it keeps the focus and does nothing. */
function StepButton({ direction, icon }: { direction: Direction; icon: LucideIcon }) {
  const leads = useNavHistory((s) => s[direction].length > 0);
  const hint = useShortcutHint(direction);
  return (
    <button type="button" className="icon-btn" aria-label={strings[direction]} aria-disabled={!leads}
      onClick={() => void useNavHistory.getState().step(direction)} {...hint}>
      <Icon icon={icon} />
    </button>
  );
}

export function HistoryButtons() {
  return (
    <div className="history-buttons">
      <StepButton direction="back" icon={ArrowLeft} />
      <StepButton direction="forward" icon={ArrowRight} />
    </div>
  );
}
