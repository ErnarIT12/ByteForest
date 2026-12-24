import { describe, expect, it } from 'vitest';
import { handleBrowserMenu } from './webviewGuard';

describe('the browser menu', () => {
  const click = (target: object, selection: object | null = null) => {
    const event = new Event('contextmenu', { cancelable: true });
    Object.defineProperty(event, 'target', { value: target });
    handleBrowserMenu(event as MouseEvent, selection as Selection | null);
    return event.defaultPrevented ? 'hidden' : 'shown';
  };

  it('stays for text fields only', () => {
    expect(click({ tagName: 'INPUT', selectionStart: 0 })).toBe('shown');
    expect(click({ tagName: 'TEXTAREA', selectionStart: 0 })).toBe('shown');
    expect(click({ tagName: 'INPUT', type: 'number', selectionStart: null })).toBe('shown');
    expect(click({ tagName: 'INPUT', type: 'checkbox', selectionStart: null })).toBe('hidden');
    expect(click({ tagName: 'SELECT' })).toBe('hidden');
    expect(click({ tagName: 'DIV' })).toBe('hidden');
  });

  it('stays for selected text, which can be copied there', () => {
    const target = { tagName: 'DD' };
    const selection = (inside: boolean, isCollapsed = false) => ({ isCollapsed, containsNode: () => inside });
    expect(click(target, selection(true))).toBe('shown');
    expect(click(target, selection(false))).toBe('hidden');
    expect(click(target, selection(true, true))).toBe('hidden');
  });
});
