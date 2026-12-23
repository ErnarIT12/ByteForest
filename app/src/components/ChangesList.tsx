import { useEffect, useState } from 'react';
import { topChanges, type ChangeEntry, type ChangeList } from '../api';
import { changesSummary, deltaCell } from '../diffView';
import { formatBytes } from '../format';
import { useAppStore } from '../store';
import { strings } from '../strings';

const LIMIT = 200;

interface Loaded {
  key: string;
  list?: ChangeList;
  error?: string;
}

function ChangeRow({ change, onOpen }: { change: ChangeEntry; onOpen: (change: ChangeEntry) => void }) {
  const gone = change.status === 'removed';
  const cell = deltaCell(change);
  return (
    <tr>
      <td>
        <button type="button" className="match-name" onClick={() => onOpen(change)}
          title={gone ? `${change.path}\n${strings.changeOpensFolder}` : change.path}>
          {change.name}
        </button>
      </td>
      <td>{change.base === null ? '—' : formatBytes(change.base)}</td>
      <td>{gone ? '—' : formatBytes(change.current)}</td>
      <td>{cell && <span className={`delta ${cell.tone}`}>{cell.text}</span>}</td>
    </tr>
  );
}

/** The biggest changes since the snapshot; a row opens the item, or the folder it was in. */
export function ChangesList({ scanId, active, onOpen, opening, navigationError }: {
  scanId: number;
  active: boolean;
  onOpen: (change: ChangeEntry) => void;
  opening: boolean;
  navigationError: string | null;
}) {
  const generation = useAppStore((s) => s.generation);
  const comparing = useAppStore((s) => s.baseline !== null);
  const key = `${scanId}:${generation}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const current = loaded?.key === key ? loaded : null;

  useEffect(() => {
    if (!active || !comparing || current) return;
    let alive = true;
    topChanges(scanId, LIMIT).then(
      (list) => { if (alive) setLoaded({ key, list }); },
      (error: unknown) => { if (alive) setLoaded({ key, error: String(error) }); },
    );
    return () => { alive = false; };
  }, [active, comparing, current, key, scanId]);

  const list = current?.list;
  return (
    <section className="file-search" aria-label={strings.changesMode}>
      <p className="file-result-summary" role="status">
        {opening ? 'Locating file…' : !current ? strings.changesLoading : list && changesSummary(list)}
      </p>
      {(navigationError || current?.error) && (
        <p className="file-result-summary" role="alert">
          {navigationError || `${strings.changesFailed}: ${current?.error}`}
        </p>
      )}
      {list && list.changes.length > 0 && (
        <div className="matches-scroll">
          <table className="matches changes-table">
            <thead>
              <tr>
                <th scope="col">{strings.colName}</th>
                <th scope="col">{strings.changesBefore}</th>
                <th scope="col">{strings.changesNow}</th>
                <th scope="col">{strings.colChange}</th>
              </tr>
            </thead>
            <tbody>
              {list.changes.map((change) => (
                <ChangeRow key={`${change.status}:${change.path}`} change={change} onOpen={onOpen} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
