import { useEffect, useRef, useState } from 'react';
import type { DiscardItem, FailedItem } from '../api';
import { lossText, outcomeText } from '../discardModel';
import { revealQueued, useDiscardPile } from '../discardPile';
import { formatBytes, formatInt } from '../format';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { File, Folder, Icon, Trash2, X } from './Icon';
import { LastCopiesNote } from './LastCopiesNote';
import { ProgressBar } from './ProgressBar';

/** Rows shown at first, and added by every "Show more". */
const PAGE_SIZE = 100;

/** The queue of items to move to the Recycle Bin / Trash in one go. */
export function CleanupQueue() {
  const summary = useDiscardPile((s) => s.summary);
  const busy = useDiscardPile((s) => s.busy);
  const outcome = useDiscardPile((s) => s.outcome);
  const left = useDiscardPile((s) => s.left);
  const section = useRef<HTMLElement>(null);
  const count = summary?.count ?? 0;

  return (
    <section ref={section} className="cleanup-card queue" aria-labelledby="cleanup-queue" aria-busy={busy}
      tabIndex={-1}>
      <h2 id="cleanup-queue" className="queue-heading">
        <Icon icon={Trash2} />
        {strings.discardTitle}
      </h2>
      <p className="queue-left" role="status">{left && lossText(left)}</p>
      {!summary || count === 0 ? (
        <p className="queue-empty">{strings.discardEmpty}</p>
      ) : (
        <>
          <p className="queue-summary" aria-live="polite">
            {strings.discardSummary(formatInt(count), formatBytes(summary.bytes), count === 1)}
          </p>
          <LastCopiesNote summary={summary} />
          <QueueList items={summary.items} busy={busy} />
          {busy ? <MoveProgress /> : <QueueActions />}
        </>
      )}
      {/* Always there, so that assistive technology notices when it gets its text. */}
      <p className="queue-result" role="status">{outcome && outcomeText(outcome)}</p>
      {outcome && <OutcomeDetails failed={outcome.failed} onDismiss={() => {
        useDiscardPile.getState().dismissOutcome();
        section.current?.focus();
      }} />}
    </section>
  );
}

function QueueList({ items, busy }: { items: readonly DiscardItem[]; busy: boolean }) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  const remaining = Math.max(0, items.length - limit);
  return (
    <>
      <ul className="queue-list" aria-label={strings.discardListLabel}>
        {items.slice(0, limit).map((item) => (
          <li key={item.id} className="queue-row">
            <button type="button" className="queue-item" title={item.path}
              aria-label={strings.discardShowItem(item.name, item.path)}
              onClick={() => void revealQueued(item.id)}>
              <Icon icon={item.is_dir ? Folder : File}
                className={`kind-icon ${item.is_dir ? 'folder' : 'file'}`} />
              <span className="queue-name">{item.path}</span>
              <span className="queue-size">{formatBytes(item.size)}</span>
            </button>
            <button type="button" className="icon-btn queue-remove" disabled={busy}
              aria-label={strings.discardRemoveItem(item.name)}
              title={strings.removeFromDiscardPile}
              onClick={() => useDiscardPile.getState().remove(item.id)}>
              <Icon icon={X} />
            </button>
          </li>
        ))}
      </ul>
      {remaining > 0 && (
        <button type="button" className="btn queue-more" onClick={() => setLimit(limit + PAGE_SIZE)}>
          {strings.showMoreRows(formatInt(Math.min(PAGE_SIZE, remaining)), formatInt(remaining))}
        </button>
      )}
    </>
  );
}

function QueueActions() {
  const isMac = useAppStore((s) => s.isMac);
  const scanning = useAppStore((s) => s.scanning);
  return (
    <>
      <div className="queue-actions">
        <button type="button" className="btn"
          onClick={() => useDiscardPile.getState().clear()}>{strings.discardClear}</button>
        <button type="button" className="btn danger" disabled={scanning}
          aria-describedby={scanning ? 'queue-blocked' : undefined}
          onClick={() => void useDiscardPile.getState().requestMoveAll()}>
          {strings.discardMoveAll(isMac)}
        </button>
      </div>
      {scanning && <p id="queue-blocked" className="queue-blocked">{strings.scanRunning}</p>}
    </>
  );
}

/**
 * How far the running batch is, with a way to stop it. "Stop" stands where "Clear" was, not
 * where "Move all" was: the second click of a double click must not stop what the first began.
 */
function MoveProgress() {
  const progress = useDiscardPile((s) => s.progress);
  const stopping = useDiscardPile((s) => s.stopping);
  const stop = useRef<HTMLButtonElement>(null);
  const done = progress?.done ?? 0;
  const total = progress?.total ?? 0;

  // The button that started the batch is gone; keep the keyboard focus next to it.
  useEffect(() => stop.current?.focus(), []);

  return (
    <div className="queue-progress">
      <p>{strings.discardMovingProgress(formatInt(Math.min(done + 1, total)), formatInt(total))}</p>
      <ProgressBar label={strings.discardProgressLabel} value={total > 0 ? done / total : 0} />
      <button type="button" className="btn" ref={stop} aria-disabled={stopping}
        onClick={() => useDiscardPile.getState().stopMoveAll()}>
        {stopping ? strings.discardStopping : strings.discardStop}
      </button>
    </div>
  );
}

/** What the last batch could not move, one click away. */
function OutcomeDetails({ failed, onDismiss }: {
  failed: readonly FailedItem[];
  onDismiss: () => void;
}) {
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
      <button type="button" className="btn" ref={dismiss} onClick={onDismiss}>{strings.dismiss}</button>
    </div>
  );
}
