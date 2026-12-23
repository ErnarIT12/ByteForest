import { useEffect, useRef, useState } from 'react';
import { copyNodePath, exportReport, nodeDetails, revealNodeInFileManager, type NodeDetails } from '../api';
import { deltaCell } from '../diffView';
import { formatBytes, formatDelta, formatFiletime, formatInt, formatScanShare } from '../format';
import { toggleQueued, useDiscardPile } from '../discardPile';
import { openDupesIn } from '../dupesSearch';
import { useFileActions } from '../fileActions';
import { canChangeDisk } from '../snapshotsModel';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { FileName } from './FileName';
import { FileTypeBreakdown } from './FileTypeBreakdown';

export function NodeDetailsPanel({ scanId, id, scanSize }: { scanId: number; id: number; scanSize: number }) {
  const [details, setDetails] = useState<NodeDetails | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const aliveRef = useRef(true);
  const isMac = useAppStore((s) => s.isMac);
  const rootId = useAppStore((s) => s.rootId);
  const comparing = useAppStore((s) => s.baseline !== null);
  const readOnly = useAppStore((s) => !canChangeDisk(s.resultSource));
  const scanning = useAppStore((s) => s.scanning);
  const queued = useDiscardPile((s) => s.idSet.has(id));

  useEffect(() => {
    aliveRef.current = true;
    let alive = true;
    nodeDetails(scanId, id).then(
      (value) => { if (alive) setDetails(value); },
      (error: unknown) => { if (alive) setNotice(String(error)); },
    );
    return () => {
      alive = false;
      aliveRef.current = false;
    };
  }, [scanId, id]);

  const perform = async (action: (scan: number, node: number) => Promise<void>, success = '') => {
    setNotice('');
    setBusy(true);
    try {
      await action(scanId, id);
      if (aliveRef.current) setNotice(success);
    } catch (error) {
      if (aliveRef.current) setNotice(String(error));
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  };

  const exportFolderReport = async () => {
    setNotice('');
    setBusy(true);
    try {
      const path = await exportReport(scanId, id);
      if (aliveRef.current && path) setNotice(strings.reportExported(path));
    } catch (error) {
      if (aliveRef.current) setNotice(`${strings.reportExportFailed}: ${String(error)}`);
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  };

  const blocked = readOnly
    ? strings.snapshotReadOnly
    : details?.protected && strings.protectedReason[details.protected];
  const cannotMove = blocked || (scanning ? strings.scanRunning : null);
  const diff = details?.node.diff;
  const change = deltaCell(diff);

  return (
    <section className="node-details" aria-label="Selection details">
      {details && (
        <>
          <div className="details-scroll">
            <div className="details-hero">
              <div className="details-heading">
                <strong className="details-name" title={details.node.name}><FileName text={details.node.name} /></strong>
                <strong className="selection-size">{formatBytes(details.node.size)}</strong>
              </div>
              <div className="details-path" title={details.path}><FileName text={details.path} /></div>
              <div className="share-meter" aria-hidden="true"><span style={{
                width: scanSize > 0 ? Math.min(100, details.node.size * 100 / scanSize) + '%' : '0%',
              }} /></div>
            </div>
            <section className="inspector-card" aria-label="Details">
              <h3 className="inspector-card-title">Details</h3>
              <dl>
                <div><dt>Kind</dt><dd>{details.node.is_dir ? 'Folder' : 'File'}</dd></div>
                <div><dt>Of scan</dt><dd>{formatScanShare(details.node.size, scanSize)}</dd></div>
                <div><dt>Allocated (estimate)</dt><dd>{formatBytes(details.node.alloc)}</dd></div>
                <div><dt>Modified</dt><dd>{formatFiletime(details.node.mtime) || '—'}</dd></div>
                {comparing && change && diff && (
                  <div><dt>{strings.sinceSnapshot}</dt><dd>
                    <span className={`delta ${change.tone}`}>
                      {diff.status === 'added' ? `${change.text} ${formatDelta(diff.delta)}` : change.text}
                    </span>
                  </dd></div>
                )}
                {comparing && diff?.removed && (
                  <div><dt>{strings.goneSinceSnapshot}</dt>
                    <dd>{strings.goneSummary(formatInt(diff.removed.count), formatBytes(diff.removed.bytes))}</dd></div>
                )}
              </dl>
              {details.incomplete && <p className="details-note">{strings.detailsIncomplete}</p>}
              {details.in_cloud && (
                <p className="details-note">{details.node.is_dir ? strings.detailsPartlyInCloud : strings.detailsInCloud}</p>
              )}
            </section>
            {details.node.is_dir && (
              <FileTypeBreakdown scanId={scanId} id={id} name={details.node.name} />
            )}
          </div>
          <footer className="details-footer">
            {details.node.is_dir && (
              <div className="details-actions">
                <button type="button" className="btn" disabled={busy}
                  onClick={() => void exportFolderReport()}>{strings.exportReport}</button>
                <button type="button" className="btn" disabled={busy || readOnly}
                  title={readOnly ? strings.snapshotReadOnly : undefined}
                  onClick={() => openDupesIn({ id, name: details.node.name })}>
                  {strings.findDupesHere}
                </button>
              </div>
            )}
            {details.has_native_path ? (
              <div className="details-actions">
                <button type="button" className="btn" disabled={busy}
                  onClick={() => void perform(copyNodePath, strings.pathCopied)}>{strings.copyPath}</button>
                <button type="button" className="btn" disabled={busy}
                  onClick={() => void perform(revealNodeInFileManager)}>
                  {isMac ? strings.showInFinder : strings.showInExplorer}
                </button>
                {id !== rootId && (
                  <button type="button" className="btn" aria-pressed={queued}
                    disabled={!!blocked && !queued} title={blocked || undefined}
                    onClick={() => toggleQueued(id)}>
                    {queued ? strings.removeFromDiscardPile : strings.addToDiscardPile}
                  </button>
                )}
                {id !== rootId && (
                  <button type="button" className="btn danger" disabled={busy || !!cannotMove}
                    title={cannotMove || undefined}
                    onClick={() => void useFileActions.getState().requestTrash(scanId, id)}>
                    {isMac ? strings.moveToTrash : strings.moveToRecycleBin}
                  </button>
                )}
              </div>
            ) : <p className="muted">{strings.noNativePath}</p>}
            {cannotMove && id !== rootId && <p className="muted details-blocked">{cannotMove}</p>}
            {notice && <p className="details-notice" role="status">{notice}</p>}
          </footer>
        </>
      )}
      {!details && notice && <p className="details-notice" role="status">{notice}</p>}
    </section>
  );
}
