import type { ProcessGroup, ProcessSort } from '../api';
import { formatBytes } from '../format';
import {
  barWidthPct,
  formatCpuPct,
  isExpandable,
  metricValue,
  visibleMembers,
} from '../processGroupsModel';
import { strings } from '../strings';
import { ChevronRight, Icon } from './Icon';

/** One application row; multi-process groups are a button that reveals their members. */
export function ProcessGroupRow({
  group,
  sort,
  max,
  expanded,
  onToggle,
}: {
  group: ProcessGroup;
  sort: ProcessSort;
  max: number;
  expanded: boolean;
  onToggle: (key: string) => void;
}) {
  const expandable = isExpandable(group);
  const open = expandable && expanded;
  const listId = `process-members-${group.key.replace(/[^a-z0-9_-]/gi, '_')}`;
  const cells = (
    <>
      <span className="process-name">
        <span className="process-chevron" data-open={open || undefined} aria-hidden="true">
          {expandable && <Icon icon={ChevronRight} size={14} />}
        </span>
        <span className="process-label">{group.name}</span>
        {expandable && <span className="process-count">{strings.overviewGroupCount(group.member_count)}</span>}
      </span>
      <span className="process-bar" aria-hidden="true">
        <span style={{ width: `${barWidthPct(metricValue(group, sort), max)}%` }} />
      </span>
      <span className="process-cpu">{formatCpuPct(group.cpu_pct)}</span>
      <span className="process-mem">{formatBytes(group.memory_bytes)}</span>
    </>
  );

  const members = open ? visibleMembers(group, sort) : null;

  return (
    <li className="process-group">
      {expandable ? (
        <button
          type="button"
          className="process-row process-toggle"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-label={`${strings.overviewGroupToggle(group.name)}, ${strings.overviewGroupCount(group.member_count)}`}
          onClick={() => onToggle(group.key)}
        >
          {cells}
        </button>
      ) : (
        <div className="process-row">{cells}</div>
      )}
      {members && (
        <ul className="process-members" id={listId}>
          {members.shown.map((member) => (
            <li key={member.pid} className="process-row process-member">
              <span className="process-name">
                <span className="process-label">{strings.overviewPid(member.pid)}</span>
              </span>
              <span aria-hidden="true" />
              <span className="process-cpu">{formatCpuPct(member.cpu_pct)}</span>
              <span className="process-mem">{formatBytes(member.memory_bytes)}</span>
            </li>
          ))}
          {members.more > 0 && (
            <li className="process-more">{strings.overviewGroupMore(members.more)}</li>
          )}
        </ul>
      )}
    </li>
  );
}
