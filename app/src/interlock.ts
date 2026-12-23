/** What has to end before anything else may start. */
import { useDiscardPile } from './discardPile';
import { useFileActions } from './fileActions';

/** `moving` while items go to the Recycle Bin, `asking` while a question waits for an answer. */
export function heldBy(): 'moving' | 'asking' | null {
  const { busy, confirming } = useDiscardPile.getState();
  const { confirm } = useFileActions.getState();
  if (busy || confirm?.busy) return 'moving';
  return confirming || confirm ? 'asking' : null;
}
