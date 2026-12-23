import type { NodeView } from '../api';
import { formatBytes, formatInt } from '../format';
import { strings } from '../strings';

/** The size of the whole result and what it consists of. */
export function ScanTotals({ root }: { root: NodeView }) {
  return (
    <dl className="scan-totals">
      <div><dt>{strings.totalScanned}</dt><dd>{formatBytes(root.size)}</dd></div>
      <div><dt>{strings.totalFiles}</dt><dd>{formatInt(root.files)}</dd></div>
      <div><dt>{strings.totalFolders}</dt><dd>{formatInt(root.dirs)}</dd></div>
    </dl>
  );
}
