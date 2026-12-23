import { useCallback, useMemo, useState } from 'react';
import type { DuplicateGroup } from '../api';
import { DUPES_PAGE_SIZE, listGroups, type KeepRule } from '../dupesModel';
import { useRowKeys } from '../hooks/useRowKeys';
import { strings } from '../strings';
import { DuplicateGroupCard } from './DuplicateGroupCard';

/** The groups that were found, a page of them at a time. */
export function DuplicateList({ scanId, groups, loading, chosen, menuOf, onMenu, onOpen }: {
  scanId: number;
  groups: readonly DuplicateGroup[];
  /** Other groups are on their way. */
  loading: boolean;
  /** The rule that was chosen last. */
  chosen: KeepRule | null;
  /** The group whose menu is open. */
  menuOf: string | null;
  onMenu: (button: Element, groupKey: string, groups: readonly DuplicateGroup[]) => void;
  onOpen: (id: number) => void;
}) {
  const [limit, setLimit] = useState(DUPES_PAGE_SIZE);
  /** How often each group was asked for more copies. */
  const [more, setMore] = useState<Readonly<Record<string, number>>>({});
  const { listed, rows: count } = useMemo(() => listGroups(groups.slice(0, limit), more), [groups, limit, more]);
  const rows = useRowKeys<HTMLUListElement>(count);
  const showMore = useCallback(
    (key: string) => setMore((before) => ({ ...before, [key]: (before[key] ?? 0) + 1 })),
    [],
  );
  const remaining = groups.length - listed.length;
  return (
    <div className="dupes-groups-scroll">
      <ul className="dupes-groups" aria-label={strings.dupesGroups} aria-busy={loading} {...rows.props}>
        {listed.map(({ key, group, shown, start, rows: taken }) => (
          <DuplicateGroupCard key={key} scanId={scanId} groupKey={key} group={group} shown={shown} start={start}
            active={rows.active >= start && rows.active < start + taken ? rows.active : null}
            chosen={chosen} menuOpen={menuOf === key} onMenu={onMenu} onMore={showMore} onOpen={onOpen} />
        ))}
      </ul>
      {remaining > 0 && (
        <button type="button" className="btn dupes-show-more" onClick={() => {
          rows.continueAt(count);
          setLimit(limit + DUPES_PAGE_SIZE);
        }}>
          {strings.showMoreRows(Math.min(DUPES_PAGE_SIZE, remaining), remaining)}
        </button>
      )}
    </div>
  );
}
