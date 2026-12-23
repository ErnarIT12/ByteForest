/** Keys that work in the whole window. */
import { heldBy } from './interlock';
import { isTypingTarget } from './keys';
import { handleQuitShortcut } from './quitShortcut';
import { useAppStore } from './store';
import { handleReloadKeys } from './webviewGuard';

export function handleShortcut(event: KeyboardEvent): void {
  const { isMac, resultView, goUp } = useAppStore.getState();
  if (handleReloadKeys(event) || handleQuitShortcut(event, isMac)) return;
  const plain = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
  if (event.defaultPrevented || !plain || isTypingTarget(event.target) || heldBy()) return;
  if (event.key === 'Backspace' && resultView === 'map') {
    event.preventDefault();
    goUp();
  }
}
