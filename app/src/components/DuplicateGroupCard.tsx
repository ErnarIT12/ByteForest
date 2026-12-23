import { memo, useMemo } from 'react';
import type { DuplicateCopy, DuplicateGroup } from '../api';
import { goesWith, setQueued, useDiscardPile } from '../discardPile';
import { COPIES_STEP, keepChoices, keepText, onlyCopyLeft, shownCopies, type KeepRule } from '../dupesModel';
import { openMenuOn } from '../fileActions';
import { formatBytes, formatFiletime } from '../format';
import { useRangePick } from '../hooks/useRangePick';
import { folderOf, sharedFolders, spellControls } from '../names';
import { folderAbove } from '../selectionModel';
import { strings } from '../strings';
import { FileKindIcon } from './FileKindIcon';
import { FileName, PathText } from './FileName';
import { ChevronDown, CircleAlert, Icon } from './Icon';

/** What the group can free or, in the same place, that no copy of it would stay. */
function GroupBalance({ group }: { group: DuplicateGroup }) {
  const lost = useDiscardPile((s) => group.copies.some((copy) => s.lastCopyIds.has(copy.id)));
  return (
    <span className={lost ? 'dupe-group-lost' : 'dupe-group-reclaimable'} role="status">
      {lost && <Icon icon={CircleAlert} />}
      {lost ? strings.dupesNoCopyStays : strings.dupesGroupReclaimable(formatBytes(group.reclaimable))}
    </span>
  );
}

const CopyRow = memo(function CopyRow({ scanId, copy, row, reachable, shared, kept, onPick, onOpen }: {
  scanId: number;
  copy: DuplicateCopy;
  row: number;
  /** Tab leads to this row; the arrow keys lead to the others. */
  reachable: boolean;
  /** How much of its folder's path the copies have in common. */
  shared: number;
  /** All others go. */
  kept: boolean;
  onPick: (id: number, on: boolean, extend: boolean) => void;
  onOpen: (id: number) => void;
}) {
  const queued = useDiscardPile((s) => s.idSet.has(copy.id));
  const within = useDiscardPile((s) => folderAbove(copy.path, s.folders));
  const busy = useDiscardPile((s) => s.busy);
  const tabIndex = reachable ? 0 : -1;
  const path = spellControls(copy.path);
  const goes = queued || within !== null;
  return (
    <tr data-row={row} className={goes ? 'is-queued' : undefined} onContextMenu={openMenuOn(scanId, copy.id)}>
      <td className="col-check">
        <label title={within === null ? undefined : strings.goesWith(within)}>
          <input type="checkbox" tabIndex={tabIndex} checked={goes} disabled={busy || within !== null}
            aria-label={strings.selectForCleanup(copy.path)}
            onChange={({ target, nativeEvent }) =>
              onPick(copy.id, target.checked, (nativeEvent as MouseEvent).shiftKey)} />
        </label>
      </td>
      <td className="copy-name">
        <div>
          <button type="button" className="match-name" tabIndex={tabIndex} title={strings.searchShowInMap(path)}
            onClick={() => onOpen(copy.id)}>
            <FileKindIcon node={copy.id} name={copy.name} directory={false} />
            <span className="match-title"><FileName text={copy.name} /></span>
          </button>
          {kept && <span className="badge">{strings.dupesKept}</span>}
        </div>
      </td>
      <td title={path}><PathText path={folderOf(copy.path)} shared={shared} /></td>
      <td className="copy-date">{formatFiletime(copy.mtime) || '—'}</td>
    </tr>
  );
});

/** Files with the same contents: what they are, which of them stay and where each one is. */
export const DuplicateGroupCard = memo(function DuplicateGroupCard({
  scanId, groupKey, group, shown, start, active, chosen, menuOpen, onMenu, onMore, onOpen,
}: {
  scanId: number;
  groupKey: string;
  group: DuplicateGroup;
  /** How many copies have a row. */
  shown: number;
  /** The number of its first row in the list. */
  start: number;
  /** The row that Tab leads to, or null when that is in another group. */
  active: number | null;
  /** The rule that was chosen last. */
  chosen: KeepRule | null;
  menuOpen: boolean;
  onMenu: (button: Element, groupKey: string, groups: readonly DuplicateGroup[]) => void;
  onMore: (groupKey: string) => void;
  onOpen: (id: number) => void;
}) {
  const { copies } = group;
  const { name } = copies[0];
  const choices = useMemo(() => keepChoices([group]), [group]);
  const keep = useDiscardPile((s) => keepText(choices, goesWith(s), chosen));
  const kept = useDiscardPile((s) => onlyCopyLeft(copies, goesWith(s)));
  const busy = useDiscardPile((s) => s.busy);
  const rows = useMemo(() => shownCopies(copies, shown, kept), [copies, shown, kept]);
  const shared = useMemo(() => sharedFolders(copies.map(({ path }) => folderOf(path))), [copies]);
  const pick = useRangePick(useMemo(() => rows.map(({ id }) => id), [rows]), setQueued);
  const remaining = copies.length - shown;
  const tabIndex = (row: number) => (row === active ? 0 : -1);
  return (
    <li className="dupe-group">
      <header data-row={start} title={strings.dupesHashTitle(group.hash)}>
        <h2>{strings.dupesGroupCopies(copies.length, formatBytes(group.size))}</h2>
        <GroupBalance group={group} />
        <button type="button" className="btn keep-button" tabIndex={tabIndex(start)} disabled={busy}
          aria-label={strings.dupesKeepOf(keep, name)} aria-haspopup="menu" aria-expanded={menuOpen}
          onClick={({ currentTarget }) => onMenu(currentTarget, groupKey, [group])}>
          {keep}
          <Icon icon={ChevronDown} />
        </button>
      </header>
      <table className="matches" aria-label={strings.dupesCopiesOf(name)}>
        <tbody>
          {rows.map((copy, index) => (
            <CopyRow key={copy.id} scanId={scanId} copy={copy} row={start + 1 + index}
              reachable={start + 1 + index === active} shared={shared} kept={copy.id === kept}
              onPick={pick} onOpen={onOpen} />
          ))}
        </tbody>
      </table>
      {remaining > 0 && (
        // Another element every time, so that the focus goes on at the first copy that was added.
        <div key={shown} className="dupe-more" data-row={start + 1 + shown}>
          <button type="button" className="btn" tabIndex={tabIndex(start + 1 + shown)} onClick={() => onMore(groupKey)}>
            {strings.showMoreRows(Math.min(COPIES_STEP, remaining), remaining)}
          </button>
        </div>
      )}
    </li>
  );
});
