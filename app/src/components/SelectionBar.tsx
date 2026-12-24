import { formatBytes, formatScanShare } from '../format';
import { useNodeDetails } from '../hooks/useNodeDetails';
import { useResultName } from '../hooks/useResultName';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { FileKindIcon } from './FileKindIcon';
import { FileName } from './FileName';
import { NodeActions } from './NodeActions';
import './nodeDetails.css';

/** The details in one line, below a map that has taken their place. */
export function SelectionBar({ scanId, scanSize }: { scanId: number; scanSize: number }) {
  const { details, error, stale } = useNodeDetails(scanId);
  const rootId = useAppStore((s) => s.rootId);
  const resultName = useResultName();
  if (!details) return <div className="map-selection" role={error ? 'alert' : undefined}>{error}</div>;
  const { id, size, is_dir } = details.node;
  const name = id === rootId ? resultName : details.node.name;
  return (
    <section className="map-selection" aria-label={strings.detailsLabel} aria-busy={stale}>
      <FileKindIcon node={id} name={details.node.name} directory={is_dir} />
      <h2 title={details.path}><FileName text={name} /></h2>
      <strong>{formatBytes(size)}</strong>
      <span>{strings.detailsShare(formatScanShare(size, scanSize))}</span>
      <NodeActions scanId={scanId} details={details} stale={stale} />
    </section>
  );
}
