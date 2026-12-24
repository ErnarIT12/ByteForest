import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  startScan: vi.fn(), listDrives: vi.fn(), quitApp: vi.fn(), pickFolder: vi.fn(), locateNode: vi.fn(),
}));
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), ...api }));
const { findFiles } = vi.hoisted(() => ({ findFiles: vi.fn() }));
vi.mock('./fileSearch', () => ({ findFiles }));

import type { DiscardSummary, NodeView } from './api';
import { useDiscardPile } from './discardPile';
import { useDupesSearch } from './dupesSearch';
import { useFileActions } from './fileActions';
import { coverWindow } from './interlock';
import { chordText } from './keys';
import { useNavHistory } from './navHistory';
import { usePalette } from './paletteModel';
import { SHORTCUTS, handleMouseButton, handleShortcut, shortcut } from './shortcuts';
import { useAppStore } from './store';
import { strings } from './strings';

const app = () => useAppStore.getState();
const crumbs = [{ id: 0, name: 'C:' }, { id: 1, name: 'Users' }, { id: 2, name: 'Demo' }];

/** Presses a key; tells whether the web view is kept from doing something of its own with it. */
function press(init: Partial<KeyboardEvent>) {
  const event = new Event('keydown', { cancelable: true });
  const values = {
    key: '', code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false,
    isComposing: false, target: null, ...init,
  };
  for (const [name, value] of Object.entries(values)) Object.defineProperty(event, name, { value });
  handleShortcut(event as unknown as KeyboardEvent);
  return event.defaultPrevented;
}

const inField = { target: { tagName: 'INPUT', type: 'search' } as unknown as EventTarget };
const onCheckbox = { target: { tagName: 'INPUT', type: 'checkbox' } as unknown as EventTarget };
const step = vi.fn(async () => {});

beforeEach(() => {
  vi.clearAllMocks();
  api.startScan.mockResolvedValue(2);
  api.listDrives.mockResolvedValue([]);
  api.quitApp.mockResolvedValue(undefined);
  api.pickFolder.mockResolvedValue(null);
  app().reset();
  useAppStore.setState({
    root: { id: 0, name: 'Demo' } as NodeView, rootId: 0, resultScanId: 1, resultTarget: 'C:\\Demo',
    resultView: 'map', focusId: 2, focusPath: crumbs, isMac: false,
  });
  useDiscardPile.setState({ busy: false, confirming: null });
  useFileActions.setState({ confirm: null, trashing: false, notice: '' });
  useDupesSearch.setState({ job: null });
  useNavHistory.setState({ step });
});

describe('the table of shortcuts', () => {
  it('has a combination for one thing only', () => {
    for (const isMac of [false, true]) {
      const all = SHORTCUTS.flatMap((s) => s[isMac ? 'mac' : 'windows'].map((chord) => chordText(chord, isMac)));
      expect(new Set(all).size).toBe(all.length);
    }
  });

  it('names what the window is known by', () => {
    const hint = (id: Parameters<typeof shortcut>[0]) =>
      [chordText(shortcut(id).windows[0], false), chordText(shortcut(id).mac[0], true)];
    expect(hint('back')).toEqual(['Alt+←', '⌘[']);
    expect(hint('forward')).toEqual(['Alt+→', '⌘]']);
    expect(hint('refresh')).toEqual(['F5', '⌘R']);
    expect(hint('map')).toEqual(['Ctrl+2', '⌘2']);
    expect(hint('quit')).toEqual(['Ctrl+Q', '⌘Q']);
  });
});

describe('a shortcut', () => {
  it('goes back and forward', () => {
    expect(press({ key: 'ArrowLeft', altKey: true })).toBe(true);
    expect(step).toHaveBeenLastCalledWith('back');
    press({ key: 'ArrowRight', altKey: true });
    expect(step).toHaveBeenLastCalledWith('forward');
    press({ key: 'BrowserBack' });
    expect(step).toHaveBeenLastCalledWith('back');
    expect(step).toHaveBeenCalledTimes(3);
  });

  it('is with Cmd on a Mac', () => {
    useAppStore.setState({ isMac: true });
    press({ key: 'ArrowLeft', altKey: true });
    press({ key: '1', code: 'Digit1', ctrlKey: true });
    expect(step).not.toHaveBeenCalled();
    expect(app().resultView).toBe('map');
    press({ key: '[', code: 'BracketLeft', metaKey: true });
    expect(step).toHaveBeenCalledExactlyOnceWith('back');
    press({ key: '1', code: 'Digit1', metaKey: true });
    expect(app().resultView).toBe('overview');
  });

  it('opens the views in the order of the sidebar, and Settings', () => {
    const opened = ['1', '2', '3', '4', '5', '6', ','].map((key) => {
      expect(press({ key, ctrlKey: true })).toBe(true);
      return app().resultView;
    });
    expect(opened).toEqual(['overview', 'map', 'files', 'dupes', 'history', 'cleanup', 'settings']);
  });

  it('opens nothing that has nothing to show', () => {
    useAppStore.setState({ root: null, resultView: 'overview' });
    for (const key of ['3', '4', '6', 'f']) expect(press({ key, ctrlKey: true })).toBe(false);
    expect(app().resultView).toBe('overview');
    expect(findFiles).not.toHaveBeenCalled();
    press({ key: '2', ctrlKey: true });
    expect(app().resultView).toBe('map');
    press({ key: '5', ctrlKey: true });
    expect(app().resultView).toBe('history');
  });

  it('finds files and chooses a folder', () => {
    press({ key: 'f', ctrlKey: true });
    expect(findFiles).toHaveBeenCalledOnce();
    press({ key: 'o', ctrlKey: true });
    expect(api.pickFolder).toHaveBeenCalledOnce();
  });

  it('works where nothing is typed, such as on a checkbox', () => {
    press({ key: '1', ctrlKey: true, ...onCheckbox });
    expect(app().resultView).toBe('overview');
  });

  it('is nothing in a text field, while a word is composed, or if a view has taken the key', () => {
    for (const more of [inField, { isComposing: true }, { defaultPrevented: true }]) {
      press({ key: '1', ctrlKey: true, ...more });
      press({ key: 'Backspace', ...more });
    }
    expect([app().resultView, app().focusId]).toEqual(['map', 2]);
  });

  it('opens the palette, also from a text field, but not while a word is composed there', () => {
    const isOpen = () => usePalette.getState().open;
    press({ key: 'k', ctrlKey: true, isComposing: true, ...inField });
    expect(isOpen()).toBe(false);
    expect(press({ key: 'k', ctrlKey: true, ...inField })).toBe(true);
    expect(isOpen()).toBe(true);
    usePalette.setState({ open: false });
    const uncover = coverWindow();
    press({ key: 'k', ctrlKey: true });
    uncover();
    expect(isOpen()).toBe(false);
  });

  it('is nothing while a dialog or a menu is open', () => {
    const uncover = coverWindow();
    press({ key: '1', ctrlKey: true });
    press({ key: 'Backspace' });
    press({ key: 'F5' });
    expect([app().resultView, app().focusId]).toEqual(['map', 2]);
    expect(api.startScan).not.toHaveBeenCalled();
    uncover();
    press({ key: '1', ctrlKey: true });
    expect(app().resultView).toBe('overview');
  });

  it('happens once, however long the keys are held', () => {
    expect(press({ key: 'ArrowLeft', altKey: true, repeat: true })).toBe(true);
    expect(press({ key: 'Backspace', repeat: true })).toBe(true);
    expect(step).not.toHaveBeenCalled();
    expect(app().focusId).toBe(2);
  });
});

describe('Backspace', () => {
  it('goes up one folder on the map', () => {
    expect(press({ key: 'Backspace' })).toBe(true);
    expect(app().focusId).toBe(1);
  });

  it('does nothing where no map is to be seen', () => {
    for (const resultView of ['overview', 'files', 'dupes', 'history', 'cleanup', 'settings'] as const) {
      useAppStore.setState({ resultView });
      expect(press({ key: 'Backspace' })).toBe(false);
    }
    expect(app().focusId).toBe(2);
  });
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
    expect(press(init)).toBe(true);
    expect(api.startScan).toHaveBeenCalledExactlyOnceWith('C:\\Demo');
  });

  it('are not mistaken for others', () => {
    for (const init of [
      { key: 'r', code: 'KeyR' },
      { key: 'r', code: 'KeyR', ctrlKey: true, altKey: true },
      { key: 't', code: 'KeyT', ctrlKey: true },
      { key: 'F6' },
    ]) {
      expect(press(init)).toBe(false);
    }
    expect(api.startScan).not.toHaveBeenCalled();
  });

  it('never reload the page and never interrupt anything', () => {
    const quiet = (init: Partial<KeyboardEvent> = {}) => {
      expect(press({ key: 'F5', ...init })).toBe(true);
      expect(api.startScan).not.toHaveBeenCalled();
    };
    quiet({ repeat: true });
    quiet({ isComposing: true });
    quiet(inField);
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

describe('quitting', () => {
  it.each([false, true])('works on both systems and over a dialog (mac=%s)', (isMac) => {
    useAppStore.setState({ isMac });
    const uncover = coverWindow();
    expect(press({ key: 'q', code: 'KeyQ', ctrlKey: !isMac, metaKey: isMac })).toBe(true);
    uncover();
    expect(api.quitApp).toHaveBeenCalledOnce();
  });

  // The menu of a Mac would quit at once if the key were left to it.
  it('works while something is typed as well, but not in the middle of a composed word', () => {
    press({ key: 'q', ctrlKey: true, isComposing: true, ...inField });
    expect(api.quitApp).not.toHaveBeenCalled();
    expect(press({ key: 'q', ctrlKey: true, ...inField })).toBe(true);
    expect(api.quitApp).toHaveBeenCalledOnce();
  });

  it('takes the plain combination only', () => {
    for (const init of [
      { key: 'q' },
      { key: 'q', metaKey: true },
      { key: 'q', ctrlKey: true, shiftKey: true },
      { key: 'w', ctrlKey: true },
      { key: 'q', ctrlKey: true, repeat: true },
    ]) {
      press(init);
    }
    expect(api.quitApp).not.toHaveBeenCalled();
  });

  it.each([
    ['of the cleanup list', () => useDiscardPile.setState({ busy: true })],
    ['of one item that was confirmed', () => useFileActions.setState({ confirm: { busy: true } as never })],
    ['of one item that needs no question', () => useFileActions.setState({ trashing: true })],
  ])('has to be asked twice in the middle of a move %s', (_what, begin) => {
    begin();
    press({ key: 'q', ctrlKey: true });
    expect(api.quitApp).not.toHaveBeenCalled();
    expect(useFileActions.getState().notice).toBe(strings.quitWhileMoving);
    press({ key: 'q', ctrlKey: true });
    expect(api.quitApp).toHaveBeenCalledOnce();
  });

  it('says so if it fails', async () => {
    api.quitApp.mockRejectedValue('no');
    press({ key: 'q', ctrlKey: true });
    await vi.waitFor(() => expect(app().problem?.title).toBe(strings.quitFailed));
    expect(app().problem?.text).toBe('No.');
  });
});

describe('the side buttons of a mouse', () => {
  const click = (button: number) => {
    const event = new Event('mouseup', { cancelable: true });
    Object.defineProperty(event, 'button', { value: button });
    handleMouseButton(event as MouseEvent);
    return event.defaultPrevented;
  };

  it('go back and forward', () => {
    expect([click(3), click(4)]).toEqual([true, true]);
    expect(step.mock.calls).toEqual([['back'], ['forward']]);
  });

  it('are nothing under a dialog, and the other buttons are as ever', () => {
    const uncover = coverWindow();
    expect(click(3)).toBe(true);
    uncover();
    expect([click(0), click(1), click(2)]).toEqual([false, false, false]);
    expect(step).not.toHaveBeenCalled();
  });
});
