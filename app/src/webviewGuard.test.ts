import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ startScan: vi.fn(), listDrives: vi.fn() }));
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), ...api }));

import type { DiscardSummary, NodeView } from './api';
import { useDiscardPile } from './discardPile';
import { useDupesSearch } from './dupesSearch';
import { useFileActions } from './fileActions';
import { useAppStore } from './store';
import { handleBrowserMenu, handleReloadKeys } from './webviewGuard';

const root = { id: 0, name: 'Demo' } as NodeView;

function key(init: Partial<KeyboardEvent>) {
  const event = Object.assign(new Event('keydown', { cancelable: true }), {
    key: '', code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false,
    isComposing: false,
  });
  for (const [name, value] of Object.entries(init)) Object.defineProperty(event, name, { value });
  return event as unknown as KeyboardEvent;
}

const press = (init: Partial<KeyboardEvent>) => {
  const event = key(init);
  return { handled: handleReloadKeys(event), prevented: event.defaultPrevented };
};

beforeEach(() => {
  vi.clearAllMocks();
  api.startScan.mockResolvedValue(2);
  api.listDrives.mockResolvedValue([]);
  useAppStore.getState().reset();
  useAppStore.setState({ root, rootId: 0, resultScanId: 1, resultTarget: 'C:\\Demo', resultView: 'map' });
  useDiscardPile.setState({ busy: false, confirming: null });
  useFileActions.setState({ confirm: null });
  useDupesSearch.setState({ job: null });
});

describe('the reload keys', () => {
  it.each([
    ['F5', { key: 'F5' }],
    ['Ctrl+F5', { key: 'F5', ctrlKey: true }],
    ['Ctrl+R', { key: 'r', code: 'KeyR', ctrlKey: true }],
    ['Ctrl+Shift+R', { key: 'R', code: 'KeyR', ctrlKey: true, shiftKey: true }],
    ['Cmd+R', { key: 'r', code: 'KeyR', metaKey: true }],
    ['Ctrl+R on a Russian layout', { key: 'к', code: 'KeyR', ctrlKey: true }],
    ['the refresh key', { key: 'BrowserRefresh' }],
  ])('%s scans the shown location again', (_name, init) => {
    expect(press(init)).toEqual({ handled: true, prevented: true });
    expect(api.startScan).toHaveBeenCalledExactlyOnceWith('C:\\Demo');
  });

  it('leaves other keys alone', () => {
    for (const init of [
      { key: 'r', code: 'KeyR' },
      { key: 'r', code: 'KeyR', ctrlKey: true, altKey: true },
      { key: 't', code: 'KeyT', ctrlKey: true },
      { key: 'F6' },
    ]) {
      expect(press(init)).toEqual({ handled: false, prevented: false });
    }
    expect(api.startScan).not.toHaveBeenCalled();
  });

  it('never reload the page and never interrupt anything', () => {
    const quiet = (init: Partial<KeyboardEvent> = {}) => {
      expect(press({ key: 'F5', ...init })).toEqual({ handled: true, prevented: true });
      expect(api.startScan).not.toHaveBeenCalled();
    };
    quiet({ repeat: true });
    quiet({ isComposing: true });
    quiet({ target: { tagName: 'INPUT' } as unknown as EventTarget });
    useDiscardPile.setState({ busy: true });
    quiet();
    useDiscardPile.setState({ busy: false, confirming: { count: 1 } as DiscardSummary });
    quiet();
    useDiscardPile.setState({ confirming: null });
    useDupesSearch.setState({ job: { id: 1, started: Promise.resolve(), progress: null, cancelling: false } });
    quiet();
    useDupesSearch.setState({ job: null });
    useAppStore.setState({ scanning: true });
    quiet();
    useAppStore.setState({ scanning: false, resultView: 'settings' });
    quiet();
    useAppStore.setState({ resultView: 'map', resultSource: { kind: 'snapshot', created_unix_ms: 1 } });
    quiet();
    useAppStore.setState({ resultSource: { kind: 'live' }, root: null, resultTarget: null });
    quiet();
    expect(api.listDrives).not.toHaveBeenCalled();
  });

  it('read the drives again on the overview', () => {
    useAppStore.setState({ resultView: 'overview' });
    press({ key: 'F5' });
    expect(api.listDrives).toHaveBeenCalledTimes(1);
    expect(api.startScan).not.toHaveBeenCalled();
  });
});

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
