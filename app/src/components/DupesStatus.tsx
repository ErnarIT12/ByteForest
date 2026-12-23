import { progressPercent } from '../dupesModel';
import { useDupesSearch } from '../dupesSearch';
import { useAppStore } from '../store';
import { strings } from '../strings';

/** The running duplicate search while another view is open, and the way back to it. */
export function DupesStatus() {
  const job = useDupesSearch((s) => s.job);
  const inView = useAppStore((s) => s.resultView === 'dupes');
  if (!job || inView) return null;
  const step = job.progress?.phase === 'Full' ? 2 : 1;
  return (
    <button
      type="button"
      className="badge badge-action"
      title={strings.dupesStatusHint}
      onClick={() => useAppStore.setState({ resultView: 'dupes' })}
    >
      {strings.dupesStatus(step, progressPercent(job.progress))}
    </button>
  );
}
