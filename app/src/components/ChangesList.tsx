import { useEffect, useState } from 'react';
import { topChanges, type ChangeEntry, type ChangeList } from '../api';
import { changesSummary, deltaCell } from '../diffView';
import { formatBytes, formatDelta, formatInt } from '../format';
import { messageOf } from '../problems';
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
  const badge = gone || change.status === 'added' ? deltaCell(change) : null;
  return (
    <tr>
      <td>
        <span className="change-name">
          <button type="button" className="match-name" onClick={() => onOpen(change)}
            title={gone ? `${change.path}\n${strings.changeOpensFolder}` : change.path}>
            <span className="match-title">{change.name}</span>
          </button>
          {badge && <span className={`delta ${badge.tone}`}>{badge.text}</span>}
        </span>
      </td>
      <td className="change-before">{change.base === null ? '—' : formatBytes(change.base)}</td>
      <td>{gone ? '—' : formatBytes(change.current)}</td>
      <td><span className={change.delta > 0 ? 'delta grown' : 'delta shrunk'}>{formatDelta(change.delta)}</span></td>
    </tr>
  );
}

/**
 * The biggest changes since the snapshot; a row opens the item, or the folder it was in.
 * `first` limits the rows until the user asks for all of them.
 */
export function ChangesList({ scanId, active, first, onOpen, opening, navigationError }: {
  scanId: number;
  active: boolean;
  first?: number;
  onOpen: (change: ChangeEntry) => void;
  opening: boolean;
  navigationError: string | null;
}) {
  const generation = useAppStore((s) => s.generation);
  const comparing = useAppStore((s) => s.baseline !== null);
  const key = `${scanId}:${generation}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [showAll, setShowAll] = useState(false);
  const current = loaded?.key === key ? loaded : null;

  useEffect(() => {
    if (!active || !comparing || current) return;
    let alive = true;
    topChanges(scanId, LIMIT).then(
      (list) => { if (alive) setLoaded({ key, list }); },
      (error: unknown) => { if (alive) setLoaded({ key, error: messageOf(error) }); },
    );
    return () => { alive = false; };
  }, [active, comparing, current, key, scanId]);

  const list = current?.list;
  const cut = first !== undefined && (list?.changes.length ?? 0) > first;
  return (
    <section className="changes" aria-label={strings.changesMode}>
      <p className="changes-summary" role="status">
        {opening ? strings.searchLocating : !current ? strings.changesLoading : list && changesSummary(list)}
      </p>
      {(navigationError || current?.error) && (
        <p className="changes-summary" role="alert">
          {navigationError || `${strings.changesFailed}: ${current?.error}`}
        </p>
      )}
      {list && list.changes.length > 0 && (
        <div className="matches-scroll">
          <table className="matches changes-table">
            <thead>
              <tr>
                <th scope="col">{strings.colName}</th>
                <th scope="col" className="change-before">{strings.changesBefore}</th>
                <th scope="col">{strings.changesNow}</th>
                <th scope="col">{strings.colChange}</th>
              </tr>
            </thead>
            <tbody>
              {(cut && !showAll ? list.changes.slice(0, first) : list.changes).map((change) => (
                <ChangeRow key={`${change.status}:${change.path}`} change={change} onOpen={onOpen} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {cut && (
        <button type="button" className="btn changes-more" onClick={() => setShowAll(!showAll)}>
          {showAll ? strings.changesShowFewer : strings.changesShowAll(formatInt(list!.changes.length))}
        </button>
      )}
    </section>
  );
}
