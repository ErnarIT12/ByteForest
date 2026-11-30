import type { ProcessSort } from '../api';
import { strings } from '../strings';

/** Memory | CPU switch for the Overview app list. */
export function ProcessSortToggle({
  sort,
  onChange,
}: {
  sort: ProcessSort;
  onChange: (sort: ProcessSort) => void;
}) {
  return (
    <div className="segmented" role="group" aria-label={strings.overviewSortLabel}>
      <button type="button" aria-pressed={sort === 'memory'} onClick={() => onChange('memory')}>
        {strings.overviewSortMemory}
      </button>
      <button type="button" aria-pressed={sort === 'cpu'} onClick={() => onChange('cpu')}>
        {strings.overviewSortCpu}
      </button>
    </div>
  );
}
