import { quitApp } from './api';
import { useAppStore } from './store';
import { strings } from './strings';

export function requestQuit() {
  return quitApp().catch((error: unknown) => {
    useAppStore.setState({ errorTitle: strings.quitFailed, error: String(error) });
  });
}

/** True when keyboard focus is inside a text-entry or form control. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { isContentEditable?: boolean; tagName?: string };
  return (
    Boolean(el.isContentEditable) ||
    (typeof el.tagName === 'string' && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName.toUpperCase()))
  );
}

type ShortcutEvent = Pick<
  KeyboardEvent,
  'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'repeat' | 'defaultPrevented' | 'preventDefault'
> & {
  target?: EventTarget | null;
  isComposing?: boolean;
};

export function handleQuitShortcut(event: ShortcutEvent, isMac: boolean): boolean {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    isTypingTarget(event.target ?? null) ||
    event.key.toLowerCase() !== 'q' ||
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
