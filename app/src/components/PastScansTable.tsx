import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { BaselineInfo, PastScan } from '../api';
import { buildSnapshotRowEntries } from '../contextMenu';
import { formatBytes, formatInt } from '../format';
import { lastChange } from '../historyModel';
import { useRowKeys } from '../hooks/useRowKeys';
import { compareWithAutoSnapshotId, openAutoSnapshot, removeAutoSnapshot } from '../snapshots';
import { compareDisabledReason, formatUnixMsFull, isOnScreen, isScan, type ResultContext } from '../snapshotsModel';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { ChangeText } from './ChangeText';
import { ConfirmDialog } from './ConfirmDialog';
import { ContextMenu } from './ContextMenu';
import { Ellipsis, Icon } from './Icon';

/** Rows at first, so that the next location is not far away. */
const FIRST_ROWS = 5;
/** Rows that every "Show more" adds. */
const PAGE_SIZE = 50;

/** What can be done with a scan: its snapshot is compared with the result on the screen or opened. */
function RowActions({ scan, name, when, context, baseline, tabIndex, onMenu }: {
  scan: PastScan;
  name: string;
  when: string;
  context: ResultContext;
  /** What the result on the screen is compared with. */
  baseline: BaselineInfo | null;
  tabIndex: number;
  onMenu: (button: HTMLButtonElement) => void;
}) {
  const { snapshot } = scan;
  const { scanning } = context;
  const state = isOnScreen(context, scan) ? strings.snapshotOnScreen
    : baseline && isScan(scan, baseline.label, baseline.created_unix_ms) ? strings.snapshotCompared : null;
  if (snapshot === null) {
    return state ? <span>{state}</span> : <span title={strings.sizeOnlyWhy}>{strings.sizeOnly}</span>;
  }
  // A scan that runs stops both for a moment, but does not make one into the other.
  const compares = compareDisabledReason({ ...context, scanning: false }, scan) === null;
  const why = scanning ? strings.scanRunning : undefined;
  return (
    <>
      {state ? <span>{state}</span> : compares ? (
        <button type="button" className="btn" tabIndex={tabIndex} disabled={scanning} title={why ?? strings.compareHint}
          aria-label={strings.snapshotCompareAria(name, when)}
          onClick={() => void compareWithAutoSnapshotId(snapshot)}>{strings.compare}</button>
      ) : (
        <button type="button" className="btn" tabIndex={tabIndex} disabled={scanning} title={why}
          aria-label={strings.snapshotOpenAria(name, when)}
          onClick={() => void openAutoSnapshot(snapshot)}>{strings.snapshotOpen}</button>
      )}
      <button type="button" className="icon-btn" tabIndex={tabIndex} aria-haspopup="menu"
        aria-label={strings.snapshotMoreActions(name, when)} title={strings.moreActions}
        onClick={(event) => onMenu(event.currentTarget)}>
        <Icon icon={Ellipsis} />
      </button>
    </>
  );
}

/** A row that something is done with. The list may be another one by the time that is over. */
interface Picked {
  scan: PastScan;
  /** Its number among the rows that have controls. */
  row: number;
}

/** Every scan of one location with its size and what changed since the one before. */
export function PastScansTable({ name, scans, mixed }: {
  name: string;
  /** Newest first. */
  scans: readonly PastScan[];
  /** Whether it matters how a scan was made. */
  mixed: boolean;
}) {
  const [limit, setLimit] = useState(FIRST_ROWS);
  const context: ResultContext = useAppStore(useShallow(
    ({ scanning, resultScanId, resultTarget, resultSource }) => ({ scanning, resultScanId, resultTarget, resultSource }),
  ));
  const baseline = useAppStore((s) => s.baseline);
  const [menu, setMenu] = useState<Picked & { x: number; y: number } | null>(null);
  const [confirm, setConfirm] = useState<Picked & { busy: boolean } | null>(null);
  const shown = scans.slice(0, limit);
  const remaining = scans.length - shown.length;
  // The arrow keys pass over scans that nothing can be done with.
  const saved = shown.filter(({ snapshot }) => snapshot !== null);
  const rows = useRowKeys<HTMLTableSectionElement>(saved.length);

  const remove = async ({ scan, row }: Picked) => {
    if (scan.snapshot === null) return;
    setConfirm({ scan, row, busy: true });
    await removeAutoSnapshot(scan.snapshot);
    rows.continueAt(row);
    setConfirm(null);
  };

  return (
    <>
      <table className="matches past-scans-table" aria-label={strings.pastScansLabel(name)}>
        <thead>
          <tr>
            <th scope="col">{strings.colScanned}</th>
            <th scope="col">{strings.colSize}</th>
            <th scope="col">{strings.colChange}</th>
            <th scope="col"><span className="sr-only">{strings.colActions}</span></th>
          </tr>
        </thead>
        <tbody {...rows.props}>
          {shown.map((scan, index) => {
            const when = formatUnixMsFull(scan.finished_unix_ms);
            const change = lastChange(scans, index);
            const row = saved.indexOf(scan);
            return (
              <tr key={scan.finished_unix_ms} data-row={row < 0 ? undefined : row}>
                <th scope="row">
                  {when}
                  {mixed && scan.method === 'Mft' && <span> · {strings.asAdministrator}</span>}
                </th>
                <td>{scan.bytes === null ? '—' : formatBytes(scan.bytes)}</td>
                <td title={change ? strings.sinceWhen(formatUnixMsFull(change.since.finished_unix_ms)) : undefined}>
                  {change ? <ChangeText bytes={change.bytes} /> : '—'}
                </td>
                <td>
                  <RowActions scan={scan} name={name} when={when} context={context} baseline={baseline}
                    tabIndex={row === rows.active ? 0 : -1}
                    onMenu={(button) => {
                      const { left, bottom } = button.getBoundingClientRect();
                      setMenu({ scan, row, x: left, y: bottom + 4 });
                    }} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {remaining > 0 && (
        <button type="button" className="btn past-scans-more" onClick={() => {
          rows.continueAt(saved.length);
          setLimit(limit + PAGE_SIZE);
        }}>
          {strings.showMoreRows(formatInt(Math.min(PAGE_SIZE, remaining)), formatInt(remaining))}
        </button>
      )}
      {menu && (
        <ContextMenu x={menu.x} y={menu.y} label={strings.moreActions}
          entries={buildSnapshotRowEntries({
            openReason: context.scanning ? strings.scanRunning : null,
            compareReason: compareDisabledReason(context, menu.scan),
          })}
          onSelect={(action) => {
            const { scan, row } = menu;
            setMenu(null);
            if (scan.snapshot === null) return;
            if (action === 'snapshotRowOpen') void openAutoSnapshot(scan.snapshot);
            else if (action === 'snapshotRowCompare') void compareWithAutoSnapshotId(scan.snapshot);
            else if (action === 'snapshotRowDelete') setConfirm({ scan, row, busy: false });
          }}
          onClose={() => setMenu(null)} />
      )}
      {confirm && (
        <ConfirmDialog idBase="snapshot-delete" title={strings.snapshotDeleteTitle} busy={confirm.busy}
          confirmLabel={strings.snapshotDeleteConfirm} onCancel={() => setConfirm(null)}
          onConfirm={() => void remove(confirm)}>
          <p>{strings.snapshotDeleteBody(name, formatUnixMsFull(confirm.scan.finished_unix_ms))}</p>
        </ConfirmDialog>
      )}
    </>
  );
}
