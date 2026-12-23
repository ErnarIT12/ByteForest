import { useEffect, useRef, useState, type RefObject } from 'react';
import type { DiscardItem, FailedItem } from '../api';
import { lossText, outcomeText } from '../discardModel';
import { showInTree, useDiscardPile } from '../discardPile';
import { openMenuOn, showTrash } from '../fileActions';
import { formatBytes, formatInt } from '../format';
import { useRowKeys } from '../hooks/useRowKeys';
import { spellControls } from '../names';
import { driveOf } from '../spaceForecast';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { PathText } from './FileName';
import { Icon, X } from './Icon';
import { LastCopiesNote } from './MoveNotes';
import { ProgressBar } from './ProgressBar';
import { SpaceForecast } from './SpaceForecast';

/** Rows shown at first, and added by every "Show more". */
const PAGE_SIZE = 100;

/** The queue of items to move to the Recycle Bin / Trash in one go. */
export function CleanupQueue({ readOnly }: { readOnly: boolean }) {
  const summary = useDiscardPile((s) => s.summary);
  const busy = useDiscardPile((s) => s.busy);
  const outcome = useDiscardPile((s) => s.outcome);
  const left = useDiscardPile((s) => s.left);
  const isMac = useAppStore((s) => s.isMac);
  const panel = useRef<HTMLElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const count = summary?.count ?? 0;

  // What a batch did stands above the items that are left.
  useEffect(() => {
    if (outcome) scroll.current?.scrollTo(0, 0);
  }, [outcome]);

  return (
    <section ref={panel} className="cleanup-card queue" aria-labelledby="cleanup-queue" aria-busy={busy}
      tabIndex={-1}>
      <header>
        <h2 id="cleanup-queue">{strings.discardTitle}</h2>
        {count > 0 && (busy ? <StopButton /> : <ClearButton panel={panel} />)}
        {summary && count > 0 && (
          <p className="queue-summary" aria-live="polite">
            {strings.discardSummary(formatInt(count), formatBytes(summary.bytes), count === 1)}
          </p>
        )}
      </header>
      <div className="queue-scroll" ref={scroll}>
        <p className="queue-left" role="status">{left && lossText(left)}</p>
        {/* Always there, so that assistive technology notices when it gets its text. */}
        <p className="queue-result" role="status">{outcome && outcomeText(outcome, isMac)}</p>
        {outcome && <OutcomeDetails failed={outcome.failed} moved={outcome.moved > 0} onDismiss={() => {
          useDiscardPile.getState().dismissOutcome();
          panel.current?.focus();
        }} />}
        {summary && count > 0 ? (
          <>
            <LastCopiesNote summary={summary} />
            <QueueList items={summary.items} busy={busy} panel={panel} />
          </>
        ) : <p>{readOnly ? strings.snapshotReadOnly : strings.discardEmpty}</p>}
      </div>
      {summary && count > 0 && (
        <footer>
          <Forecast alloc={summary.alloc} />
          {busy ? <MoveProgress /> : <MoveAll />}
        </footer>
      )}
    </section>
  );
}

function QueueRow({ item, index, reachable, busy }: {
  item: DiscardItem;
  index: number;
  /** Tab leads to this row; the arrow keys lead to the others. */
  reachable: boolean;
  busy: boolean;
}) {
  const scanId = useDiscardPile((s) => s.scanId);
  const tabIndex = reachable ? 0 : -1;
  return (
    <li className="queue-row" data-row={index} onContextMenu={openMenuOn(scanId, item.id)}>
      <button type="button" className="queue-item" title={spellControls(item.path)} tabIndex={tabIndex}
        aria-label={strings.discardShowItem(item.name, item.path)} onClick={() => void showInTree(item.id)}>
        <PathText path={item.path} />
        <span className="queue-size">{formatBytes(item.size)}</span>
      </button>
      <button type="button" className="icon-btn queue-remove" disabled={busy} tabIndex={tabIndex}
        aria-label={strings.discardRemoveItem(item.name)} title={strings.removeFromDiscardPile}
        onClick={() => useDiscardPile.getState().remove(item.id)}>
        <Icon icon={X} />
      </button>
    </li>
  );
}

function QueueList({ items, busy, panel }: {
  items: readonly DiscardItem[];
  busy: boolean;
  panel: RefObject<HTMLElement | null>;
}) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  const shown = items.slice(0, limit);
  const remaining = items.length - shown.length;
  const rows = useRowKeys<HTMLUListElement>(shown.length);

  // The last item was taken out: the focus has no row left to go to.
  useEffect(() => {
    const section = panel.current;
    return () => {
      if (document.activeElement === document.body) section?.focus();
    };
  }, [panel]);

  return (
    <>
      <ul className="queue-list" aria-label={strings.discardListLabel} {...rows.props}>
        {shown.map((item, index) => (
          <QueueRow key={item.id} item={item} index={index} reachable={index === rows.active} busy={busy} />
        ))}
      </ul>
      {remaining > 0 && (
        <button type="button" className="btn queue-more" onClick={() => {
          rows.continueAt(limit);
          setLimit(limit + PAGE_SIZE);
        }}>
          {strings.showMoreRows(formatInt(Math.min(PAGE_SIZE, remaining)), formatInt(remaining))}
        </button>
      )}
    </>
  );
}

function ClearButton({ panel }: { panel: RefObject<HTMLElement | null> }) {
  return (
    <button type="button" className="btn" onClick={() => {
      useDiscardPile.getState().clear();
      panel.current?.focus();
    }}>{strings.discardClear}</button>
  );
}

/**
 * Ends the running batch. It stands where "Clear" was, not where "Move all" was: the second
 * click of a double click must not stop what the first one began.
 */
function StopButton() {
  const stopping = useDiscardPile((s) => s.stopping);
  const stop = useRef<HTMLButtonElement>(null);

  // The button that started the batch is gone; keep the keyboard focus near it.
  useEffect(() => stop.current?.focus(), []);

  return (
    <button type="button" className="btn" ref={stop} aria-disabled={stopping}
      onClick={() => useDiscardPile.getState().stopMoveAll()}>
      {stopping ? strings.discardStopping : strings.discardStop}
    </button>
  );
}

function Forecast({ alloc }: { alloc: number }) {
  const drive = useAppStore((s) => driveOf(s.drives, s.resultTarget));
  const isMac = useAppStore((s) => s.isMac);
  return <SpaceForecast drive={drive} alloc={alloc} isMac={isMac} />;
}

function MoveAll() {
  const isMac = useAppStore((s) => s.isMac);
  const scanning = useAppStore((s) => s.scanning);
  return (
    <>
      <button type="button" className="btn danger" disabled={scanning}
        aria-describedby={scanning ? 'queue-blocked' : undefined}
        onClick={() => void useDiscardPile.getState().requestMoveAll()}>
        {strings.discardMoveAll(isMac)}
      </button>
      {scanning && <p id="queue-blocked">{strings.scanRunning}</p>}
    </>
  );
}

/** How far the running batch is. */
function MoveProgress() {
  const progress = useDiscardPile((s) => s.progress);
  const done = progress?.done ?? 0;
  const total = progress?.total ?? 0;
  return (
    <>
      <p>{strings.discardMovingProgress(formatInt(Math.min(done + 1, total)), formatInt(total))}</p>
      <ProgressBar label={strings.discardProgressLabel} value={total > 0 ? done / total : 0} />
    </>
  );
}

/** What the last batch could not move, one click away, and the way to what it moved. */
function OutcomeDetails({ failed, moved, onDismiss }: {
  failed: readonly FailedItem[];
  moved: boolean;
  onDismiss: () => void;
}) {
  const isMac = useAppStore((s) => s.isMac);
  const dismiss = useRef<HTMLButtonElement>(null);
  const hidden = failed.length - PAGE_SIZE;

  // "Stop" had the focus and is gone now.
  useEffect(() => {
    if (document.activeElement === document.body) dismiss.current?.focus();
  }, []);

  return (
    <div className="queue-outcome">
      {failed.length > 0 && (
        <details>
          <summary>{strings.discardFailedList(formatInt(failed.length))}</summary>
          <ul aria-label={strings.discardFailedLabel}>
            {failed.slice(0, PAGE_SIZE).map((item) => (
              <li key={item.id}>{strings.discardFailedItem(item.name, item.error)}</li>
            ))}
            {hidden > 0 && <li>{strings.andMore(formatInt(hidden))}</li>}
          </ul>
        </details>
      )}
      <div className="queue-actions">
        {moved && <button type="button" className="btn" onClick={showTrash}>{strings.openTrash(isMac)}</button>}
        <button type="button" className="btn" ref={dismiss} onClick={onDismiss}>{strings.dismiss}</button>
      </div>
    </div>
  );
}
