import { memo, useLayoutEffect, useMemo, useRef } from 'react';
import type { FileMatch } from '../api';
import { setQueued, useDiscardPile } from '../discardPile';
import { openMenuOn, useFileActions } from '../fileActions';
import { PAGE_SIZE, useFileSearch, type Found } from '../fileSearch';
import { formatBytes, formatFiletime, formatInt } from '../format';
import { useRangePick } from '../hooks/useRangePick';
import { useRowKeys } from '../hooks/useRowKeys';
import { folderOf, spellControls } from '../names';
import { sortDirection, type SortColumn } from '../searchModel';
import { folderAbove, pickedIn } from '../selectionModel';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { FileKindIcon } from './FileKindIcon';
import { FileName, PathText } from './FileName';
import { ArrowUp, FolderOpen, Icon } from './Icon';
import { SelectAllBox } from './SelectAllBox';

/** The heading of a column that the list can be sorted by. */
function SortHeading({ column, name, className, title }: {
  column: SortColumn;
  name: string;
  className: string;
  title?: string;
}) {
  const sort = useFileSearch((s) => s.sort);
  return (
    <th scope="col" className={className} aria-sort={sortDirection(column, sort)}>
      <button type="button" className="sort-button" title={title} aria-description={strings.colSortable}
        onClick={() => useFileSearch.getState().sortBy(column)}>
        <span>{name}</span>
        <Icon icon={ArrowUp} className="sort-arrow" />
      </button>
    </th>
  );
}

/** Selects all rows that are shown, or none of them. */
function SelectShown({ files, ids }: { files: readonly FileMatch[]; ids: readonly number[] }) {
  const queued = useDiscardPile((s) => s.idSet);
  const folders = useDiscardPile((s) => s.folders);
  const busy = useDiscardPile((s) => s.busy);
  const { total, selected, within } = useMemo(
    () => pickedIn(ids, files, queued, folders),
    [ids, files, queued, folders],
  );
  return (
    <SelectAllBox label={strings.searchSelectShown(formatInt(total))} selected={selected} total={total}
      disabled={busy || within === total} onChange={(all) => setQueued(ids, all)} />
  );
}

const FileRow = memo(function FileRow({ scanId, file, index, reachable, live, onPick, onOpen }: {
  scanId: number;
  file: FileMatch;
  index: number;
  /** Tab leads to this row; the arrow keys lead to the others. */
  reachable: boolean;
  live: boolean;
  onPick: (id: number, on: boolean, extend: boolean) => void;
  onOpen: (id: number) => void;
}) {
  const queued = useDiscardPile((s) => s.idSet.has(file.id));
  const within = useDiscardPile((s) => folderAbove(file.path, s.folders));
  const busy = useDiscardPile((s) => s.busy);
  const isMac = useAppStore((s) => s.isMac);
  const tabIndex = reachable ? 0 : -1;
  const path = spellControls(file.path);
  const goes = queued || within !== null;
  const reveal = isMac ? strings.showInFinder : strings.showInExplorer;
  return (
    <tr data-row={index} className={goes ? 'is-queued' : undefined} onContextMenu={openMenuOn(scanId, file.id)}>
      {live && (
        <td className="col-check">
          <label title={within === null ? undefined : strings.goesWith(within)}>
            <input type="checkbox" tabIndex={tabIndex} checked={goes} disabled={busy || within !== null}
              aria-label={strings.selectForCleanup(file.path)}
              onChange={({ target, nativeEvent }) =>
                onPick(file.id, target.checked, (nativeEvent as MouseEvent).shiftKey)} />
          </label>
        </td>
      )}
      <td>
        <button type="button" className="match-name" tabIndex={tabIndex} title={strings.searchShowInMap(path)}
          onClick={() => onOpen(file.id)}>
          <FileKindIcon node={file.id} name={file.name} directory={file.is_dir} />
          <span className="match-title"><FileName text={file.name} /></span>
        </button>
      </td>
      <td title={path}><PathText path={folderOf(file.path)} /></td>
      <td className="col-date">{formatFiletime(file.modified) || '—'}</td>
      <td className="col-size">{formatBytes(file.size)}</td>
      {live && (
        <td className="col-actions">
          <button type="button" className="icon-btn" tabIndex={tabIndex} title={reveal}
            aria-label={`${reveal}: ${file.name}`}
            onClick={() => useFileActions.getState().reveal(scanId, file.id)}>
            <Icon icon={FolderOpen} />
          </button>
        </td>
      )}
    </tr>
  );
});

/** What was found, with a page of rows at a time. A snapshot is not `live`: nothing in it can go. */
export function FileTable({ scanId, found, live, onOpen }: {
  scanId: number;
  found: Found;
  live: boolean;
  onOpen: (id: number) => void;
}) {
  const limit = useFileSearch((s) => s.rows);
  const list = useFileSearch((s) => s.list);
  const loading = useFileSearch((s) => s.loading);
  const { files, total } = found;
  const folders = found.kind === 'folders';
  const shown = useMemo(() => files.slice(0, limit), [files, limit]);
  const ids = useMemo(() => shown.map((file) => file.id), [shown]);
  const remaining = files.length - shown.length;
  const note = total > files.length ? strings.searchCut(formatInt(files.length), folders)
    : folders && strings.searchOutermost;
  const rows = useRowKeys<HTMLTableSectionElement>(shown.length, list);
  const pick = useRangePick(ids, setQueued);
  const scroller = useRef<HTMLDivElement>(null);

  // Another list starts at its top. This one is where it was left when the screen comes back.
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = useFileSearch.getState().top;
  }, [list]);
  useLayoutEffect(() => {
    const box = scroller.current;
    return () => {
      if (box) useFileSearch.setState({ top: box.scrollTop });
    };
  }, []);

  return (
    <div className="matches-scroll" ref={scroller}>
      <table className="matches files-table" aria-label={strings.filesTitle} aria-busy={loading}>
        <thead>
          <tr>
            {live && <th scope="col" className="col-check"><label><SelectShown files={shown} ids={ids} /></label></th>}
            <SortHeading column="name" name={strings.colName} className="col-name" />
            <th scope="col">{strings.colLocation}</th>
            <SortHeading column="modified" name={strings.colModified} className="col-date"
              title={folders ? strings.searchFolderDate : undefined} />
            <SortHeading column="size" name={strings.colSize} className="col-size" />
            {live && <th scope="col" className="col-actions"><span className="sr-only">{strings.colActions}</span></th>}
          </tr>
        </thead>
        <tbody {...rows.props}>
          {shown.map((file, index) => (
            <FileRow key={file.id} scanId={scanId} file={file} index={index} live={live}
              reachable={index === rows.active} onPick={pick} onOpen={onOpen} />
          ))}
        </tbody>
      </table>
      {remaining > 0 ? (
        <button type="button" className="btn files-more" onClick={() => {
          rows.continueAt(limit);
          useFileSearch.setState({ rows: limit + PAGE_SIZE });
        }}>
          {strings.showMoreRows(formatInt(Math.min(PAGE_SIZE, remaining)), formatInt(remaining))}
        </button>
      ) : note && <p className="files-end">{note}</p>}
    </div>
  );
}
