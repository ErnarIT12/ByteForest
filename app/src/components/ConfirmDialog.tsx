import { useRef, type ReactNode } from 'react';
import { strings } from '../strings';
import { Modal } from './Modal';

interface Props {
  /** Prefix of the element ids the dialog uses for its title and body. */
  idBase: string;
  title: string;
  busy: boolean;
  confirmLabel: string;
  onCancel(): void;
  onConfirm(): void;
  children: ReactNode;
}

/** Asks before something is removed; Cancel has the focus. */
export function ConfirmDialog({ idBase, title, busy, confirmLabel, onCancel, onConfirm, children }: Props) {
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <Modal alert labelledBy={`${idBase}-title`} describedBy={`${idBase}-body`} first={cancel} onCancel={onCancel}>
      <h2 id={`${idBase}-title`}>{title}</h2>
      <div id={`${idBase}-body`}>{children}</div>
      {/* Not `disabled`, which would take the focus away from the button that was pressed. */}
      <div className="modal-actions">
        <button type="button" ref={cancel} className="btn" aria-disabled={busy}
          onClick={() => !busy && onCancel()}>{strings.cancel}</button>
        <button type="button" className="btn danger" aria-disabled={busy}
          onClick={() => !busy && onConfirm()}>{busy ? strings.working : confirmLabel}</button>
      </div>
    </Modal>
  );
}
