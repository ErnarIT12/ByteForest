/**
 * Keeps the web view from behaving like a browser. Reloading the page would drop the result
 * and everything that runs, so the reload keys refresh what is on screen instead. On Windows
 * the other browser keys are off as well (`browserAcceleratorKeys` in tauri.conf.json).
 */
import { isTextField, pressedLetter } from './keys';

/** Whether a web view would reload the page for `event`. */
export function isReloadKey(event: KeyboardEvent): boolean {
  if (event.key === 'F5' || event.key === 'BrowserRefresh') return true;
  return (event.ctrlKey || event.metaKey) && !event.altKey && pressedLetter(event) === 'r';
}

/** Leaves the web view's own menu, which offers to reload, only where text can be copied. */
export function handleBrowserMenu(event: MouseEvent, selection: Selection | null): void {
  const selected = selection && !selection.isCollapsed && selection.containsNode(event.target as Node, true);
  if (!isTextField(event.target) && !selected) event.preventDefault();
}
