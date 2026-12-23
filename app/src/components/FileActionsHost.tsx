import { useEffect, useRef } from 'react';
import type { DiscardItem } from '../api';
import { buildMenuEntries } from '../contextMenu';
import { largest } from '../discardModel';
import { useDiscardPile } from '../discardPile';
import { useFileActions } from '../fileActions';
import { formatBytes, formatInt } from '../format';
import { useNotices } from '../hooks/useNotices';
import { shortenPath } from '../names';
import { canChangeDisk } from '../snapshotsModel';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { ContextMenu } from './ContextMenu';
import { FileName } from './FileName';
import { LastCopiesNote, UnseenNote, UnseenNotes } from './MoveNotes';
import './contextMenu.css';

/** Items a confirmation names one by one; the others are counted. */
const NAMED = 5;
/** Characters of a path that fit beside its size in the dialog. */
const PATH_LENGTH = 44;

/** Renders the context menu, the trash confirmation and the feedback line of file actions. */
export function FileActionsHost() {
  const menu = useFileActions((s) => s.menu);
  const confirm = useFileActions((s) => s.confirm);
  const notice = useFileActions((s) => s.notice);
  const isMac = useAppStore((s) => s.isMac);
  const rootId = useAppStore((s) => s.rootId);
  const readOnly = useAppStore((s) => !canChangeDisk(s.resultSource));
  const scanning = useAppStore((s) => s.scanning);
  const menuQueued = useDiscardPile((s) => (menu ? s.idSet.has(menu.details.node.id) : false));
  const confirmingBatch = useDiscardPile((s) => s.confirming !== null);
  useNotices();

  return (
    <>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label={strings.fileActionsLabel}
          entries={buildMenuEntries(menu.details, {
            isMac,
            isRoot: menu.details.node.id === rootId,
            queued: menuQueued,
            readOnly,
            scanning,
          })}
          onSelect={(action) => useFileActions.getState().runMenuAction(action)}
          onClose={() => useFileActions.getState().closeMenu()}
        />
      )}
      {confirm && <ConfirmTrashDialog />}
      {confirmingBatch && <ConfirmDiscardDialog />}
      <div className="action-notice" role="status" hidden={!notice}>{notice}</div>
    </>
  );
}

export interface ConfirmProps {
  /** Prefix of the element ids the dialog uses for its title and body. */
  idBase: string;
  title: string;
  busy: boolean;
  confirmLabel: string;
  onCancel(): void;
  onConfirm(): void;
  children: React.ReactNode;
}

/** Modal that asks before something is moved to the Recycle Bin / Trash; Cancel has the focus. */
export function ConfirmDialog({ idBase, title, busy, confirmLabel, onCancel, onConfirm, children }: ConfirmProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const okRef = useRef<HTMLButtonElement>(null);

  // Default focus on Cancel; give the focus back to the trigger afterwards.
  useEffect(() => {
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelRef.current?.focus();
    return () => {
      if (trigger?.isConnected) trigger.focus();
    };
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    } else if (e.key === 'Tab') {
      // Two buttons only: keep the focus inside the dialog.
      e.preventDefault();
      const buttons = [cancelRef.current, okRef.current].filter(
        (b): b is HTMLButtonElement => !!b && !b.disabled,
      );
      if (buttons.length === 0) return;
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = e.shiftKey ? (at <= 0 ? buttons.length - 1 : at - 1) : (at + 1) % buttons.length;
      buttons[next].focus();
    }
  };

  return (
    <div className="modal-backdrop" onKeyDown={onKeyDown}>
      <div
        className="modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${idBase}-title`}
        aria-describedby={`${idBase}-body`}
      >
        <h2 id={`${idBase}-title`}>{title}</h2>
        <div id={`${idBase}-body`}>{children}</div>
        <div className="modal-actions">
          <button type="button" ref={cancelRef} className="btn" disabled={busy}
            onClick={onCancel}>{strings.cancel}</button>
          <button type="button" ref={okRef} className="btn danger" disabled={busy}
            onClick={onConfirm}>{busy ? strings.working : confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

/** Asks before one node is moved to the Recycle Bin / Trash. */
function ConfirmTrashDialog() {
  const confirm = useFileActions((s) => s.confirm)!;
  const isMac = useAppStore((s) => s.isMac);
  const { node } = confirm.details;
  const bin = strings.trashBinName(isMac);
  return (
    <ConfirmDialog
      idBase="trash"
      title={strings.confirmTrashTitle(bin)}
      busy={confirm.busy}
      confirmLabel={isMac ? strings.moveToTrash : strings.moveToRecycleBin}
      onCancel={() => useFileActions.getState().cancelTrash()}
      onConfirm={() => void useFileActions.getState().confirmTrash()}
    >
      <p className="modal-name"><FileName text={node.name} /></p>
      <p>{strings.confirmTrashSize(formatBytes(node.size))}</p>
      {node.is_dir && (
        <p>{strings.confirmTrashFolderContents(formatInt(node.files), formatInt(node.dirs))}</p>
      )}
      <UnseenNote item={confirm.details} isDir={node.is_dir} />
      <p>{strings.confirmTrashBody(bin)}</p>
    </ConfirmDialog>
  );
}

/** Asks before the whole Discard Pile is moved to the Recycle Bin / Trash. */
function ConfirmDiscardDialog() {
  const queue = useDiscardPile((s) => s.confirming)!;
  const { count, bytes } = queue;
  const isMac = useAppStore((s) => s.isMac);
  const bin = strings.trashBinName(isMac);
  return (
    <ConfirmDialog
      idBase="discard"
      title={strings.discardConfirmTitle(formatInt(count), bin, count === 1)}
      busy={false}
      confirmLabel={isMac ? strings.moveToTrash : strings.moveToRecycleBin}
      onCancel={() => useDiscardPile.getState().cancelMoveAll()}
      onConfirm={() => void useDiscardPile.getState().confirmMoveAll()}
    >
      <p className="modal-name">{strings.discardSummary(formatInt(count), formatBytes(bytes), count === 1)}</p>
      <LargestItems items={queue.items} />
      <LastCopiesNote summary={queue} />
      <UnseenNotes items={queue.items} />
      <p>{count === 1 ? strings.confirmTrashBody(bin) : strings.discardConfirmBody(bin)}</p>
    </ConfirmDialog>
  );
}

/** The items that matter most, so that a wrong one stands out before it is moved. */
function LargestItems({ items }: { items: readonly DiscardItem[] }) {
  const rest = items.length - NAMED;
  return (
    <ul className="modal-items">
      {largest(items, NAMED).map((item) => (
        <li key={item.id}>
          <span className="modal-item-path" title={item.path}>
            <FileName text={shortenPath(item.path, PATH_LENGTH)} />
          </span>
          <span>{formatBytes(item.size)}</span>
        </li>
      ))}
      {rest > 0 && <li>{strings.andMore(formatInt(rest))}</li>}
    </ul>
  );
}
