import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { BaselineInfo, PastScan } from '../api';
import { buildSnapshotRowEntries } from '../contextMenu';
import { formatBytes, formatInt } from '../format';
import { lastChange } from '../historyModel';
import { useRowKeys } from '../hooks/useRowKeys';
import { menuBeside } from '../menuButton';
import { compareWithAutoSnapshotId, deletePastScans, openAutoSnapshot } from '../snapshots';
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

/** What a scan is at the moment, or else the likeliest thing to do with its snapshot. */
function RowAction({ scan, name, when, context, baseline, tabIndex }: {
  scan: PastScan;
  name: string;
  when: string;
  context: ResultContext;
  /** What the result on the screen is compared with. */
  baseline: BaselineInfo | null;
  tabIndex: number;
}) {
  const { snapshot } = scan;
  const { scanning } = context;
  if (isOnScreen(context, scan)) return <span>{strings.snapshotOnScreen}</span>;
  if (baseline && isScan(scan, baseline.label, baseline.created_unix_ms)) return <span>{strings.snapshotCompared}</span>;
  if (snapshot === null) return <span title={strings.sizeOnlyWhy}>{strings.sizeOnly}</span>;
  const why = scanning ? strings.scanRunning : undefined;
  // A scan that runs stops both for a moment, but does not make one into the other.
  return compareDisabledReason({ ...context, scanning: false }, scan) === null ? (
    <button type="button" className="btn" tabIndex={tabIndex} disabled={scanning} title={why ?? strings.compareHint}
      aria-label={strings.snapshotCompareAria(name, when)}
      onClick={() => void compareWithAutoSnapshotId(snapshot)}>{strings.compare}</button>
  ) : (
    <button type="button" className="btn" tabIndex={tabIndex} disabled={scanning} title={why}
      aria-label={strings.snapshotOpenAria(name, when)}
      onClick={() => void openAutoSnapshot(snapshot)}>{strings.snapshotOpen}</button>
  );
}

/** A row that something is done with. The list may be another one by the time that is over. */
interface Picked {
  scan: PastScan;
  row: number;
}

/** Why nothing can be done with a snapshot that had to go. */
const gone = ({ snapshot }: PastScan) => (snapshot === null ? strings.sizeOnlyWhy : null);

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
  const [menu, setMenu] = useState<Picked & { at: NonNullable<ReturnType<typeof menuBeside>> } | null>(null);
  /** What is to be deleted: one scan or all of them. */
  const [confirm, setConfirm] = useState<{ picked: Picked | null; busy: boolean } | null>(null);
  const shown = scans.slice(0, limit);
  const remaining = scans.length - shown.length;
  const rows = useRowKeys<HTMLTableSectionElement>(shown.length);

  const remove = async (picked: Picked | null) => {
    setConfirm({ picked, busy: true });
    await deletePastScans(scans[0].target, picked && picked.scan.finished_unix_ms);
    if (picked) rows.continueAt(picked.row);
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
          {shown.map((scan, row) => {
            const when = formatUnixMsFull(scan.finished_unix_ms);
            const change = lastChange(scans, row);
            const tabIndex = row === rows.active ? 0 : -1;
            return (
              <tr key={scan.finished_unix_ms} data-row={row}>
                <th scope="row">
                  {when}
                  {mixed && scan.method === 'Mft' && <span> · {strings.asAdministrator}</span>}
                </th>
                <td>{scan.bytes === null ? '—' : formatBytes(scan.bytes)}</td>
                <td title={change ? strings.sinceWhen(formatUnixMsFull(change.since.finished_unix_ms)) : undefined}>
                  {change ? <ChangeText bytes={change.bytes} /> : '—'}
                </td>
                <td>
                  <RowAction scan={scan} name={name} when={when} context={context} baseline={baseline}
                    tabIndex={tabIndex} />
                  <button type="button" className="icon-btn" tabIndex={tabIndex} aria-haspopup="menu"
                    aria-label={strings.snapshotMoreActions(name, when)} title={strings.moreActions}
                    onClick={({ currentTarget }) => {
                      const at = menuBeside(currentTarget);
                      if (at) setMenu({ scan, row, at });
                    }}>
                    <Icon icon={Ellipsis} />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <footer className="past-scans-foot">
        {remaining > 0 && (
          <button type="button" className="btn" onClick={() => {
            rows.continueAt(limit);
            setLimit(limit + PAGE_SIZE);
          }}>
            {strings.showMoreRows(formatInt(Math.min(PAGE_SIZE, remaining)), formatInt(remaining))}
          </button>
        )}
        <button type="button" className="btn" aria-label={strings.historyDeleteAria(name)}
          onClick={() => setConfirm({ picked: null, busy: false })}>{strings.historyDelete}</button>
      </footer>
      {menu && (
        <ContextMenu {...menu.at} label={strings.moreActions}
          entries={buildSnapshotRowEntries({
            openReason: gone(menu.scan) ?? (context.scanning ? strings.scanRunning : null),
            compareReason: gone(menu.scan) ?? compareDisabledReason(context, menu.scan),
          })}
          onSelect={(action) => {
            const { scan, row } = menu;
            setMenu(null);
            if (action === 'snapshotRowDelete') setConfirm({ picked: { scan, row }, busy: false });
            else if (scan.snapshot === null) return;
            else if (action === 'snapshotRowOpen') void openAutoSnapshot(scan.snapshot);
            else if (action === 'snapshotRowCompare') void compareWithAutoSnapshotId(scan.snapshot);
          }}
          onClose={() => setMenu(null)} />
      )}
      {confirm && (
        <ConfirmDialog idBase="scan-delete" busy={confirm.busy} confirmLabel={strings.deleteConfirm}
          title={confirm.picked ? strings.scanDeleteTitle : strings.historyDeleteTitle(name)}
          onCancel={() => setConfirm(null)} onConfirm={() => void remove(confirm.picked)}>
          <p>
            {confirm.picked
              ? strings.scanDeleteBody(name, formatUnixMsFull(confirm.picked.scan.finished_unix_ms))
              : strings.historyDeleteBody(formatInt(scans.length), scans.length === 1)}
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}
