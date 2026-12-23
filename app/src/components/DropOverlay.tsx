import { useFolderDrop } from '../hooks/useFolderDrop';
import { folderLabel } from '../scanTargets';
import { strings } from '../strings';
import { FolderOpen, Icon, X } from './Icon';
import './dropOverlay.css';

/** Covers the window while something hovers over it and says what dropping it would do. */
export function DropOverlay() {
  const offer = useFolderDrop();
  if (!offer) return null;
  const { path, refusal } = offer;
  return (
    <div className={path === null ? 'drop-overlay refused' : 'drop-overlay'}>
      <div className="drop-card">
        <Icon icon={path === null ? X : FolderOpen} />
        <strong>{path === null ? refusal : strings.dropToScan(folderLabel(path))}</strong>
        {path !== null && <span className="drop-path">{path}</span>}
      </div>
    </div>
  );
}
