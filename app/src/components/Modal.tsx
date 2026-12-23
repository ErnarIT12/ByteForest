import { useEffect, useLayoutEffect, useRef, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { coverWindow } from '../interlock';
import { leaveFading } from '../motion';
import './modal.css';

interface Props {
  /** Ids of the elements that name and describe the dialog. */
  labelledBy: string;
  describedBy?: string;
  className?: string;
  /** Asks something that has to be answered first. */
  alert?: boolean;
  /** Closes on a click beside it as well. */
  light?: boolean;
  /** What gets the focus; the first control if it is not given. */
  first?: RefObject<HTMLElement | null>;
  onCancel(): void;
  children: ReactNode;
}

const isBeside = ({ clientX, clientY, currentTarget }: MouseEvent<HTMLDialogElement>) => {
  const box = currentTarget.getBoundingClientRect();
  return clientX < box.left || clientX > box.right || clientY < box.top || clientY > box.bottom;
};

/**
 * A dialog above everything else. While it is open nothing behind it can be used: the browser
 * keeps the focus inside, turns Esc into `cancel` and gives the focus back in the end.
 */
export function Modal({ labelledBy, describedBy, className, alert, light, first, onCancel, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  /** The mouse button went down beside the dialog, so that no text is being selected in it. */
  const pressedBeside = useRef(false);

  useLayoutEffect(coverWindow, []);

  // After the menu that led here has given back the focus: that is where it returns to.
  useEffect(() => {
    dialog.current?.showModal();
    first?.current?.focus();
  }, [first]);

  // Closed while it is still part of the page, or else the focus would not go back.
  useLayoutEffect(() => {
    const element = dialog.current;
    return () => {
      if (!element?.open) return;
      leaveFading(element);
      element.close();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      className={className ? `modal ${className}` : 'modal'}
      role={alert ? 'alertdialog' : undefined}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      // Browsers close a dialog on a second Esc even if it has to stay open.
      onClose={({ currentTarget }) => {
        if (currentTarget.isConnected && !currentTarget.open) currentTarget.showModal();
      }}
      onPointerDown={(event) => {
        pressedBeside.current = isBeside(event);
      }}
      onClick={(event) => {
        if (light && pressedBeside.current && isBeside(event)) onCancel();
        pressedBeside.current = false;
      }}
    >
      {children}
    </dialog>
  );
}
