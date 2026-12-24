import { comparisonText } from '../diffView';
import { useNow } from '../hooks/useNow';
import { focusTree } from '../showNode';
import { stopComparing } from '../snapshots';
import { formatSince } from '../snapshotsModel';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { Icon, X } from './Icon';

/** Above the tree while comparing: the tree or the list of changes, what changed, and the way out. */
export function CompareBanner({ changes, onShow }: {
  changes: boolean;
  onShow: (list: 'tree' | 'changes') => void;
}) {
  const baseline = useAppStore((s) => s.baseline);
  const target = useAppStore((s) => s.resultTarget);
  const now = useNow();
  if (!baseline) return null;
  const stop = async () => {
    await stopComparing();
    // The button has gone with the comparison.
    if (!useAppStore.getState().baseline) focusTree();
  };
  return (
    <div className="result-banner" role="group" aria-label={strings.compareBannerLabel}>
      <div className="segmented" role="group" aria-label={strings.resultModes}>
        <button type="button" aria-pressed={!changes} onClick={() => onShow('tree')}>{strings.treeMode}</button>
        <button type="button" aria-pressed={changes} onClick={() => onShow('changes')}>{strings.changesMode}</button>
      </div>
      <span title={comparisonText(baseline, target)}>
        {comparisonText(baseline, target, (ms) => formatSince(ms, now))}
      </span>
      <button type="button" className="icon-btn" aria-label={strings.snapshotStop} title={strings.snapshotStop}
        onClick={() => void stop()}>
        <Icon icon={X} />
      </button>
    </div>
  );
}
