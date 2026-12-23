/**
 * Keeps the web view from behaving like a browser. Reloading the page would drop the result
 * and everything that runs, so the reload keys refresh what is on screen instead. On Windows
 * the other browser keys are off as well (`browserAcceleratorKeys` in tauri.conf.json).
 */
import { useDupesSearch } from './dupesSearch';
import { heldBy } from './interlock';
import { isTypingTarget, pressedLetter } from './keys';
import { refresh } from './scanController';

function isReloadKey(event: KeyboardEvent): boolean {
  if (event.key === 'F5' || event.key === 'BrowserRefresh') return true;
  return (event.ctrlKey || event.metaKey) && !event.altKey && pressedLetter(event) === 'r';
}

/** Takes the reload keys. They do nothing while typing or while something runs that they would end. */
export function handleReloadKeys(event: KeyboardEvent): boolean {
  if (!isReloadKey(event)) return false;
  event.preventDefault();
  const typing = event.isComposing || isTypingTarget(event.target);
  if (!event.repeat && !typing && !heldBy() && !useDupesSearch.getState().job) refresh();
  return true;
}

/** Input types with text, and with it a menu of their own for cut, copy and paste. */
const TEXT_INPUTS = ['', 'text', 'search', 'number'];

/** Leaves the web view's own menu, which offers to reload, only where text can be copied. */
export function handleBrowserMenu(event: MouseEvent, selection: Selection | null): void {
  const target = event.target as { tagName?: string; type?: string } | null;
  const field =
    target?.tagName === 'TEXTAREA' ||
    (target?.tagName === 'INPUT' && TEXT_INPUTS.includes(target.type ?? ''));
  const selected = selection && !selection.isCollapsed && selection.containsNode(event.target as Node, true);
  if (!field && !selected) event.preventDefault();
}
