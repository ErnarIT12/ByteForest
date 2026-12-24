/** What has to end before anything else may start. */
import { useDiscardPile } from './discardPile';
import { useFileActions } from './fileActions';

/** `moving` while items go to the Recycle Bin, `asking` while a question waits for an answer. */
export function heldBy(): 'moving' | 'asking' | null {
  const { busy, confirming } = useDiscardPile.getState();
  const { confirm, trashing } = useFileActions.getState();
  if (busy || trashing || confirm?.busy) return 'moving';
  return confirming || confirm ? 'asking' : null;
}

/** Dialogs and menus that are open. */
let covers = 0;

/** Says that a dialog or a menu is open, until the function it returns is called. */
export function coverWindow(): () => void {
  covers += 1;
  return () => {
    covers -= 1;
  };
}

/** Whether a dialog or a menu is open, so that keys are meant for it and not for the window. */
export const isCovered = () => covers > 0;
