import { memo, useId, useMemo, useState } from 'react';
import type { CleanupGroup, CleanupItem } from '../api';
import { idsOf, ruleText } from '../cleanupModel';
import { useSuggestions } from '../cleanupSuggestions';
import { setQueued, showInTree, useDiscardPile } from '../discardPile';
import { openMenuOn, showTrash } from '../fileActions';
import { formatBytes, formatFiletime, formatInt } from '../format';
import { useRangePick } from '../hooks/useRangePick';
import { useRowKeys } from '../hooks/useRowKeys';
import { spellControls } from '../names';
import { folderAbove, pickedIn, type Picked } from '../selectionModel';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { Chevron } from './Chevron';
import { PathText } from './FileName';
import { SelectAllBox } from './SelectAllBox';

/** Rows shown at first, and added by every "Show more". */
const PAGE_SIZE = 100;

/** How much of `groups` is selected, all together. */
function usePicked(groups: readonly CleanupGroup[]): Picked {
  const ids = useDiscardPile((s) => s.idSet);
  const folders = useDiscardPile((s) => s.folders);
  return useMemo(() => groups.map((group) => pickedIn(idsOf(group), group.items, ids, folders)).reduce(
    (sum, one) => ({
      total: sum.total + one.total,
      selected: sum.selected + one.selected,
      within: sum.within + one.within,
    }),
    { total: 0, selected: 0, within: 0 },
  ), [groups, ids, folders]);
}

/** Adds suggested items to the queue, or takes them out. */
function pickSuggested(ids: readonly number[], on: boolean) {
  if (on) useDiscardPile.getState().addSuggested(ids);
  else setQueued(ids, false);
}

/** Selects everything in `groups` with one click, or nothing of it. */
export function SelectAll({ groups, title }: { groups: readonly CleanupGroup[]; title: string }) {
  const { total, selected, within } = usePicked(groups);
  const busy = useDiscardPile((s) => s.busy);
  // Nothing to choose: all of it goes along with folders that were selected elsewhere.
  const fixed = within === total;
  return (
    <SelectAllBox label={strings.suggestionsSelectAll(title)} selected={selected} total={total}
      title={fixed ? strings.goesWithFolders : undefined} disabled={busy || fixed}
      onChange={(all) => pickSuggested(groups.flatMap(idsOf), all)} />
  );
}

function GroupCount({ group }: { group: CleanupGroup }) {
  const { selected } = usePicked(useMemo(() => [group], [group]));
  const count = formatInt(group.count);
  return (
    <span className="suggestion-count">
      {selected > 0
        ? strings.suggestionsPicked(formatInt(selected), count)
        : strings.suggestionCount(count, group.count === 1)}
    </span>
  );
}

/** `text` with what stands between backticks set as code. */
function WithCode({ text }: { text: string }) {
  return text.split('`').map((part, i) => (i % 2 === 1 ? <code key={i}>{part}</code> : part));
}

const SuggestionRow = memo(function SuggestionRow({ item, index, scanId, reachable, canPick, onPick }: {
  item: CleanupItem;
  index: number;
  scanId: number;
  /** Tab leads to this row; the arrow keys lead to the others. */
  reachable: boolean;
  canPick: boolean;
  onPick: (id: number, on: boolean, extend: boolean) => void;
}) {
  const queued = useDiscardPile((s) => s.idSet.has(item.id));
  const within = useDiscardPile((s) => folderAbove(item.path, s.folders));
  const busy = useDiscardPile((s) => s.busy);
  const tabIndex = reachable ? 0 : -1;
  const changed = formatFiletime(item.newest);
  return (
    <li className="suggestion-row" data-row={index} onContextMenu={openMenuOn(scanId, item.id)}>
      {canPick && (
        <input type="checkbox" tabIndex={tabIndex} checked={queued || within !== null}
          disabled={busy || within !== null} title={within === null ? undefined : strings.goesWith(within)}
          aria-label={strings.selectForCleanup(item.path)}
          onChange={({ target, nativeEvent }) =>
            onPick(item.id, target.checked, (nativeEvent as MouseEvent).shiftKey)} />
      )}
      <button type="button" className="suggestion-path" tabIndex={tabIndex} title={spellControls(item.path)}
        aria-label={strings.discardShowItem(item.name, item.path)} onClick={() => void showInTree(item.id)}>
        <PathText path={item.path} />
      </button>
      {changed && <span className="suggestion-date">{strings.suggestionChanged(changed)}</span>}
      <span className="suggestion-size">{formatBytes(item.bytes)}</span>
    </li>
  );
});

function SuggestionItems({ id, group, scanId, title, canPick }: {
  id: string;
  group: CleanupGroup;
  scanId: number;
  title: string;
  canPick: boolean;
}) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  const shown = useMemo(() => group.items.slice(0, limit), [group, limit]);
  const pick = useRangePick(useMemo(() => shown.map((item) => item.id), [shown]), pickSuggested);
  const remaining = group.items.length - shown.length;
  // The backend describes the largest items only; the others just count.
  const unlisted = group.count - group.items.length;
  const rows = useRowKeys<HTMLUListElement>(shown.length);
  return (
    <div className="suggestion-items" id={id}>
      <ul aria-label={title} {...rows.props}>
        {shown.map((item, index) => (
          <SuggestionRow key={item.id} item={item} index={index} scanId={scanId}
            reachable={index === rows.active} canPick={canPick} onPick={pick} />
        ))}
      </ul>
      {remaining > 0 ? (
        <button type="button" className="btn" onClick={() => {
          rows.continueAt(limit);
          setLimit(limit + PAGE_SIZE);
        }}>
          {strings.showMoreRows(formatInt(Math.min(PAGE_SIZE, remaining)), formatInt(remaining))}
        </button>
      ) : unlisted > 0 && <p>{strings.suggestionsSmaller(formatInt(unlisted))}</p>}
    </div>
  );
}

/** One kind of things that could go: what it is, its size and, when open, every item. */
export function CleanupGroupCard({ group, scanId, open, readOnly }: {
  group: CleanupGroup;
  scanId: number;
  open: boolean;
  readOnly: boolean;
}) {
  const isMac = useAppStore((s) => s.isMac);
  const items = useId();
  const { title, text, how } = ruleText(group.rule, isMac);
  const canPick = !readOnly && group.level !== 'manual';
  const groups = useMemo(() => [group], [group]);
  return (
    <li className="suggestion-group">
      {canPick && group.level === 'safe' && <SelectAll groups={groups} title={title} />}
      <h3>
        <button type="button" className="suggestion-head" aria-expanded={open}
          aria-controls={open ? items : undefined}
          onClick={() => useSuggestions.getState().toggle(group.rule)}>
          <Chevron open={open} />
          <span className="suggestion-title">{title}</span>
          <GroupCount group={group} />
          <span className="suggestion-size">{formatBytes(group.bytes)}</span>
        </button>
      </h3>
      <div className="suggestion-text">
        <p>{text}</p>
        {how && <p className="suggestion-how"><WithCode text={how} /></p>}
        {group.rule === 'recycle_bin' && (
          <button type="button" className="btn" onClick={showTrash}>{strings.openTrash(isMac)}</button>
        )}
      </div>
      {open && <SuggestionItems id={items} group={group} scanId={scanId} title={title} canPick={canPick} />}
    </li>
  );
}
