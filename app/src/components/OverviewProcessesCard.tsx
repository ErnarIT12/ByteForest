import type { ProcessGroup } from '../api';
import { useExpandedGroups } from '../hooks/useExpandedGroups';
import { setProcessSort, useProcessSort } from '../hooks/useProcessSort';
import { maxMetric, orderGroups } from '../processGroupsModel';
import { strings } from '../strings';
import { ProcessGroupRow } from './ProcessGroupRow';
import { ProcessSortToggle } from './ProcessSortToggle';

/** Top applications (processes grouped by executable) ranked by memory or CPU. */
export function OverviewProcessesCard({ groups }: { groups: readonly ProcessGroup[] }) {
  const sort = useProcessSort();
  const ordered = orderGroups(groups, sort);
  const max = maxMetric(ordered, sort);
  const { expanded, toggle } = useExpandedGroups(ordered.map((g) => g.key));

  return (
    <section className="overview-card overview-processes" aria-label={strings.overviewTopApps}>
      <header className="overview-card-head">
        <h2>{strings.overviewTopApps}</h2>
        <ProcessSortToggle sort={sort} onChange={setProcessSort} />
      </header>

      {ordered.length === 0 ? (
        <p className="overview-empty">{strings.overviewProcessesEmpty}</p>
      ) : (
        <ul className="process-list">
          {ordered.map((group) => (
            <ProcessGroupRow
              key={group.key}
              group={group}
              sort={sort}
              max={max}
              expanded={expanded.has(group.key)}
              onToggle={toggle}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
