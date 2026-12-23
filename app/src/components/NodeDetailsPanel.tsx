import type { NodeDetails } from '../api';
import { deltaCell } from '../diffView';
import { formatBytes, formatDelta, formatFiletime, formatInt, formatScanShare } from '../format';
import { useNodeDetails } from '../hooks/useNodeDetails';
import { useResultName } from '../hooks/useResultName';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { FileKindIcon } from './FileKindIcon';
import { FileName, PathText } from './FileName';
import { FileTypeBreakdown } from './FileTypeBreakdown';
import { NodeActions } from './NodeActions';
import './nodeDetails.css';

/** What is selected, or else the open folder: its name and size, what it holds, and what can be done with it. */
export function NodeDetailsPanel({ scanId, scanSize }: { scanId: number; scanSize: number }) {
  const { details, error, stale } = useNodeDetails(scanId);
  const comparing = useAppStore((s) => s.baseline !== null);
  const rootId = useAppStore((s) => s.rootId);
  const resultName = useResultName();
  const node = details?.node;
  return (
    <aside className="inspector" aria-label={strings.detailsLabel} aria-busy={stale}>
      {error && <p className="details-error" role="alert">{error}</p>}
      {details && node && (
        <>
          <DetailsHeader details={details} name={node.id === rootId ? resultName : node.name} scanSize={scanSize} />
          <div className="details-scroll">
            <DetailsList details={details} comparing={comparing} />
            {node.is_dir && <FileTypeBreakdown scanId={scanId} id={node.id} name={node.name} />}
          </div>
          <NodeActions scanId={scanId} details={details} stale={stale} />
        </>
      )}
    </aside>
  );
}

/** Name, size, place and share of an item. It stays in sight while the rest is scrolled. */
export function DetailsHeader({ details: { node, path }, name, scanSize }: {
  details: NodeDetails;
  name: string;
  scanSize: number;
}) {
  const share = scanSize > 0 ? Math.min(100, (100 * node.size) / scanSize) : 0;
  return (
    <header className="details-header">
      <div>
        <FileKindIcon node={node.id} name={node.name} directory={node.is_dir} />
        <h2 title={name}><FileName text={name} /></h2>
        <strong>{formatBytes(node.size)}</strong>
      </div>
      <div className="details-path" title={path}><PathText path={path} /></div>
      <div className="details-share">
        <span className="share-meter" aria-hidden="true"><span style={{ width: `${share}%` }} /></span>
        {strings.detailsShare(formatScanShare(node.size, scanSize))}
      </div>
    </header>
  );
}

/** The figures of an item beside its size, and what they do not tell. */
export function DetailsList({ details, comparing }: { details: NodeDetails; comparing: boolean }) {
  const { node, incomplete, in_cloud } = details;
  const { diff } = node;
  const change = comparing ? deltaCell(diff) : null;
  const gone = comparing ? diff?.removed : null;
  return (
    <>
      <dl>
        {node.is_dir && (
          <div><dt>{strings.detailsContents}</dt><dd>{strings.contents(node.files, node.dirs)}</dd></div>
        )}
        <div><dt>{strings.detailsOnDisk}</dt><dd>{formatBytes(node.alloc)}</dd></div>
        <div><dt>{strings.colModified}</dt><dd>{formatFiletime(node.mtime) || '—'}</dd></div>
        {change && diff && (
          <div><dt>{strings.sinceSnapshot}</dt><dd>
            <span className={`delta ${change.tone}`}>
              {diff.status === 'added' ? `${change.text} ${formatDelta(diff.delta)}` : change.text}
            </span>
          </dd></div>
        )}
        {gone && (
          <div><dt>{strings.goneSinceSnapshot}</dt>
            <dd>{strings.goneSummary(formatInt(gone.count), formatBytes(gone.bytes))}</dd></div>
        )}
      </dl>
      {incomplete && <p className="details-note">{strings.detailsIncomplete}</p>}
      {in_cloud && (
        <p className="details-note">{node.is_dir ? strings.detailsPartlyInCloud : strings.detailsInCloud}</p>
      )}
    </>
  );
}
