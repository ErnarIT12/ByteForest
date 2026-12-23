import type { Problem } from '../problems';
import { requestElevation } from '../scanController';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { CircleAlert, Icon, X } from './Icon';

/** What went wrong, and what helps. */
export function ProblemNote({ problem: { title, text, restart }, elevating, onRestart, onDismiss }: {
  problem: Problem;
  elevating: boolean;
  onRestart(location: string): void;
  onDismiss(): void;
}) {
  return (
    <div className="message-bar" role="alert">
      <Icon icon={CircleAlert} className="message-mark" />
      <p><strong>{title}.</strong> {text}</p>
      {restart !== undefined && (
        <button type="button" className="btn" disabled={elevating} onClick={() => onRestart(restart)}>
          {elevating ? strings.waitingForPermission : strings.restartAsAdmin}
        </button>
      )}
      <button type="button" className="icon-btn" aria-label={strings.dismiss} title={strings.dismiss} onClick={onDismiss}>
        <Icon icon={X} />
      </button>
    </div>
  );
}

/** Under the top bar, where it covers nothing: the last thing that went wrong, until it is dismissed. */
export function ProblemBar() {
  const problem = useAppStore((s) => s.problem);
  const elevating = useAppStore((s) => s.elevating);
  const dismiss = useAppStore((s) => s.dismissProblem);
  return problem && (
    <ProblemNote problem={problem} elevating={elevating} onRestart={(location) => void requestElevation(location)}
      onDismiss={dismiss} />
  );
}
