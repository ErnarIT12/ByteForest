import { comparisonText } from '../diffView';
import { stopComparing } from '../snapshots';
import { useAppStore } from '../store';
import { strings } from '../strings';

/** Says which snapshot the result is compared with and offers to stop. */
export function CompareBanner() {
  const baseline = useAppStore((s) => s.baseline);
  const target = useAppStore((s) => s.resultTarget);
  if (!baseline) return null;
  const text = comparisonText(baseline, target);
  return (
    <div className="compare-banner" role="group" aria-label={strings.compareBannerLabel}>
      <span className="compare-text" title={text}>{text}</span>
      <button type="button" className="btn" aria-label={strings.snapshotStop} title={strings.snapshotStop}
        onClick={stopComparing}>{strings.stopComparing}</button>
    </div>
  );
}
