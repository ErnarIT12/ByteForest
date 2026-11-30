import { useState } from 'react';
import { revealNodeInFileManager, type FileMatch } from '../api';
import { toggleQueued, useDiscardPile } from '../discardPile';
import { formatBytes, formatInt } from '../format';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { FileKindIcon } from './FileKindIcon';
import { FolderOpen, Icon, Trash2 } from './Icon';

/** Parent directory of `fullPath` without repeating `name` at the end. */
function parentPathOf(fullPath: string, name: string): string {
  if (name.length > 0 && fullPath.length > name.length) {
    const cut = fullPath.length - name.length;
    const sep = fullPath[cut - 1];
    if ((sep === '\\' || sep === '/') && fullPath.endsWith(name)) {
      const parent = fullPath.slice(0, cut - 1);
      if (parent === '') return '/';
      if (/^[A-Za-z]:$/.test(parent)) return `${parent}${sep}`;
      return parent;
    }
  }
  const slash = Math.max(fullPath.lastIndexOf('\\'), fullPath.lastIndexOf('/'));
  if (slash === 0) return '/';
  if (slash > 0) {
    const parent = fullPath.slice(0, slash);
    return /^[A-Za-z]:$/.test(parent) ? `${parent}${fullPath[slash]}` : parent;
  }
  return fullPath;
}

function FileMatchRow({ file, scanId, isLive, writable, revealLabel, onOpen, onError }: {
  file: FileMatch;
  scanId: number;
  isLive: boolean;
  writable: boolean;
  revealLabel: string;
  onOpen: (id: number) => void;
  onError: (message: string | null) => void;
}) {
  const isQueued = useDiscardPile((s) => s.idSet.has(file.id));
  const busy = useDiscardPile((s) => s.busy);
  const parentDir = parentPathOf(file.path, file.name);
  return (
    <tr className={isQueued ? 'is-queued' : undefined}>
      <td>
        <div className="match-lead">
          {writable && (
            <input
              type="checkbox"
              checked={isQueued}
              disabled={busy}
              aria-label={`Select ${file.path} for cleanup`}
              onChange={() => toggleQueued(file.id)}
            />
          )}
          <button
            type="button"
            className="match-name"
            onClick={() => onOpen(file.id)}
            title={`Show in disk map: ${file.name}`}
          >
            <FileKindIcon node={file.id} name={file.name} directory={file.is_dir} />
            <span className="match-title">{file.name}</span>
            {file.is_dir && <em className="result-kind">{strings.searchFolderMarker}</em>}
          </button>
        </div>
      </td>
      <td className="cell-location" title={file.path}>{parentDir}</td>
      <td className="cell-size">{formatBytes(file.size)}</td>
      <td className="cell-actions">
        <div className="row-actions">
          {isLive && (
            <button
              type="button"
              className="icon-btn row-action"
              title={revealLabel}
              aria-label={`${revealLabel}: ${file.name}`}
              onClick={() => {
                onError(null);
                void revealNodeInFileManager(scanId, file.id).catch((err: unknown) =>
                  onError(String(err)),
                );
              }}
            >
              <Icon icon={FolderOpen} />
            </button>
          )}
          {writable && (
            <button
              type="button"
              className={`icon-btn row-action ${isQueued ? 'active' : ''}`}
              disabled={busy}
              aria-pressed={isQueued}
              title={isQueued ? strings.removeFromDiscardPile : strings.addToDiscardPile}
              aria-label={`${isQueued ? strings.removeFromDiscardPile : strings.addToDiscardPile}: ${file.name}`}
              onClick={() => toggleQueued(file.id)}
            >
              <Icon icon={Trash2} />
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}

export function SelectionFooter() {
  const count = useDiscardPile((s) => s.ids.length);
  if (count === 0) return null;
  return (
    <footer className="selection-bar">
      <span>{formatInt(count)} selected for cleanup</span>
      <button
        type="button"
        className="btn primary"
        onClick={() => useAppStore.setState({ resultView: 'cleanup' })}
      >
        Review selection
      </button>
    </footer>
  );
}

export function FileSearchResults({ files, folders, scanId, isLive, writable, revealLabel, onOpen, onError }: {
  files: FileMatch[];
  folders: boolean;
  scanId: number;
  isLive: boolean;
  writable: boolean;
  revealLabel: string;
  onOpen: (id: number) => void;
  onError: (message: string | null) => void;
}) {
  const [limit, setLimit] = useState(100);
  return (
    <div className="matches-scroll">
      <table className="matches files-table">
        <thead>
          <tr>
            <th scope="col" className="col-item">{folders ? 'Folder' : strings.colName}</th>
            <th scope="col" className="col-location">Location</th>
            <th scope="col" className="col-size" aria-sort="descending">{strings.colSize} ↓</th>
            <th scope="col" className="col-actions"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {files.slice(0, limit).map((file) => (
            <FileMatchRow
              key={file.id}
              file={file}
              scanId={scanId}
              isLive={isLive}
              writable={writable}
              revealLabel={revealLabel}
              onOpen={onOpen}
              onError={onError}
            />
          ))}
        </tbody>
      </table>
      {files.length > limit && <button type="button" className="btn results-more"
        onClick={() => setLimit(limit + 100)}>Show more</button>}
    </div>
  );
}
