import { quitApp } from './api';
import { isTypingTarget, pressedLetter } from './keys';
import { useAppStore } from './store';
import { strings } from './strings';

export function requestQuit() {
  return quitApp().catch((error: unknown) => {
    useAppStore.setState({ errorTitle: strings.quitFailed, error: String(error) });
  });
}

type ShortcutEvent = Pick<
  KeyboardEvent,
  'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'repeat' | 'defaultPrevented' | 'preventDefault'
> & {
  target?: EventTarget | null;
  code?: string;
  isComposing?: boolean;
};

export function handleQuitShortcut(event: ShortcutEvent, isMac: boolean): boolean {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    isTypingTarget(event.target ?? null) ||
    pressedLetter(event) !== 'q' ||
    event.altKey ||
    event.shiftKey ||
    event.metaKey !== isMac ||
    event.ctrlKey === isMac
  ) {
    return false;
  }
  event.preventDefault();
  if (!event.repeat) void requestQuit();
  return true;
}
