import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  nodeDetails: vi.fn(), revealNodeInFileManager: vi.fn(), openTrash: vi.fn(), listDrives: vi.fn(),
  moveNodeToTrash: vi.fn(), exportReport: vi.fn(), locateNode: vi.fn(),
}));
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), ...api }));

import type { NodeDetails, NodeView } from './api';
import { useDiscardPile } from './discardPile';
import { refreshDrives, refreshDrivesOnReturn } from './drives';
import { openMenuOn, showTrash, useFileActions } from './fileActions';
import { useSettingsStore } from './hooks/useSettings';
import { DEFAULT_SETTINGS } from './settingsModel';
import { useAppStore } from './store';
import { strings } from './strings';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const click = () => ({ preventDefault: vi.fn(), clientX: 5, clientY: 6 });

beforeEach(() => {
  vi.resetAllMocks();
  useFileActions.setState({ menu: null, confirm: null, trashing: false, notice: '' });
  useDiscardPile.setState({ busy: false });
  useAppStore.getState().reset();
  useAppStore.setState({ resultScanId: 2 });
});

describe('openMenuOn', () => {
  it('opens the menu for the row in place of the one of the browser', async () => {
    const details = { node: { id: 7 } };
    api.nodeDetails.mockResolvedValue(details);
    const event = click();
    openMenuOn(2, 7)(event);
    await settle();
    expect(event.preventDefault).toHaveBeenCalled();
    expect(api.nodeDetails).toHaveBeenCalledWith(2, 7);
    expect(useFileActions.getState().menu).toMatchObject({ scanId: 2, details, x: 5, y: 6 });
  });

  it('opens none for a row of a result that is no longer shown', async () => {
    api.nodeDetails.mockResolvedValue({ node: { id: 7 } });
    openMenuOn(1, 7)(click());
    openMenuOn(null, 7)(click());
    await settle();
    expect(useFileActions.getState().menu).toBeNull();
  });
});

describe('opening a folder', () => {
  const details = { node: { id: 4, name: 'Downloads', is_dir: true } } as NodeDetails;

  it('shows it on the map from the menu of a list', async () => {
    vi.stubGlobal('requestAnimationFrame', vi.fn());
    useAppStore.setState({ resultView: 'files' });
    api.locateNode.mockResolvedValue([{ id: 0, name: 'C:', position: 0 }, { id: 4, name: 'Downloads', position: 2 }]);
    useFileActions.getState().act('open', 2, details);
    await settle();
    expect(useAppStore.getState()).toMatchObject({ resultView: 'map', focusId: 4 });
    vi.unstubAllGlobals();
  });

  it('tells why it did not work', async () => {
    api.locateNode.mockRejectedValue('unknown node');
    useFileActions.getState().act('open', 2, details);
    await settle();
    expect(useAppStore.getState().problem).toEqual({ title: 'Could not open the folder', text: 'Unknown node.' });
  });
});

describe('reveal', () => {
  it('names the scan that the row belongs to and tells why it did not work', async () => {
    api.revealNodeInFileManager.mockRejectedValue('scan results have changed');
    useFileActions.getState().reveal(1, 7);
    await settle();
    expect(api.revealNodeInFileManager).toHaveBeenCalledWith(1, 7);
    expect(useAppStore.getState().problem)
      .toEqual({ title: 'Could not show the item', text: 'Scan results have changed.' });
  });
});

describe('exporting a report', () => {
  const details = { node: { id: 7, name: 'photos' } } as NodeDetails;
  const report = async () => {
    useFileActions.getState().act('exportReport', 2, details);
    await settle();
    return useFileActions.getState().notice;
  };

  it('tells where it went, and why it did not work', async () => {
    api.exportReport.mockResolvedValueOnce('/files/report.csv').mockRejectedValueOnce('disk full');
    expect(await report()).toBe('Report saved as report.csv');
    expect(await report()).toBe('');
    expect(useAppStore.getState().problem).toEqual({ title: 'Could not export the report', text: 'Disk full.' });
    expect(api.exportReport).toHaveBeenCalledWith(2, 7);
  });

  it('says nothing when the dialog was closed', async () => {
    api.exportReport.mockResolvedValue(null);
    expect(await report()).toBe('');
  });
});

describe('moving an item', () => {
  const details = { node: { id: 7, name: 'old.iso' }, incomplete: false, in_cloud: false } as NodeDetails;
  beforeEach(() => useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, confirm_before_trash: false } }));
  afterEach(() => useSettingsStore.setState({ settings: DEFAULT_SETTINGS }));

  it('is done right away from the menu when no confirmation is wanted', async () => {
    api.moveNodeToTrash.mockRejectedValue('no');
    useFileActions.getState().act('trash', 2, details);
    await settle();
    expect(api.moveNodeToTrash).toHaveBeenCalledExactlyOnceWith(2, 7);
    expect(useAppStore.getState().problem).toEqual({ title: 'Could not move "old.iso"', text: 'No.' });
  });

  it('can be made to ask in any case', async () => {
    useFileActions.getState().act('trash', 2, details, true);
    await settle();
    expect(api.moveNodeToTrash).not.toHaveBeenCalled();
    expect(useFileActions.getState().confirm).toEqual({ scanId: 2, details, busy: false });
  });

  it('is not done with an item of a result that is no longer shown', async () => {
    useFileActions.getState().act('trash', 1, details);
    await settle();
    expect(api.moveNodeToTrash).not.toHaveBeenCalled();
  });
});

describe('a second request', () => {
  const details = { node: { id: 7, name: 'old.zip' }, protected: null } as unknown as NodeDetails;
  const ask = async () => {
    useFileActions.setState({ notice: '' });
    api.nodeDetails.mockResolvedValue(details);
    await useFileActions.getState().requestTrash(2, 7);
    return useFileActions.getState();
  };

  it('is refused with a reason while something is being moved', async () => {
    useFileActions.setState({ trashing: true });
    expect(await ask()).toMatchObject({ confirm: null, notice: strings.moveRunning });
    useFileActions.setState({ trashing: false });
    useDiscardPile.setState({ busy: true });
    expect(await ask()).toMatchObject({ confirm: null, notice: strings.moveRunning });
    useDiscardPile.setState({ busy: false });
    expect(await ask()).toMatchObject({ confirm: { details }, notice: '' });
  });
});

describe('the selection after a move', () => {
  const details = { node: { id: 7, name: 'old' }, incomplete: false, in_cloud: false } as NodeDetails;
  const select = (id: number | null) => useAppStore.getState().select(id);

  /** Moves 7 while `before` is selected, and selects `during` before that is over. */
  const selectedAfter = async (before: number | null, during = before): Promise<number | null> => {
    let finish: (result: unknown) => void = () => {};
    api.moveNodeToTrash.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    api.listDrives.mockResolvedValue([]);
    useAppStore.setState({ root: { id: 0, size: 9, files: 9, dirs: 9 } as NodeView });
    select(before);
    useFileActions.getState().act('trash', 2, details);
    await settle();
    select(during);
    finish({ bytes: 1, files: 1, dirs: 0, parent: 3, next: 8 });
    await settle();
    expect(useAppStore.getState().invalidation?.nodeId).toBe(7);
    return useAppStore.getState().selectedId;
  };

  beforeEach(() => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, confirm_before_trash: false } });
    // Whatever was in 7 has gone with it.
    api.locateNode.mockImplementation(async (_scan: number, id: number) => {
      if (id >= 70) throw new Error('unknown node');
      return [];
    });
  });
  afterEach(() => useSettingsStore.setState({ settings: DEFAULT_SETTINGS }));

  it('goes on to the neighbour of what was selected', async () => {
    expect(await selectedAfter(7)).toBe(8);
  });

  it('stays with what the user has selected in the meantime', async () => {
    expect(await selectedAfter(7, 5)).toBe(5);
    expect(await selectedAfter(7, null)).toBeNull();
  });

  it('stays as it is when something else was moved, as from a list', async () => {
    expect(await selectedAfter(5)).toBe(5);
    expect(await selectedAfter(null)).toBeNull();
  });

  it('is empty when the selected item went with its folder', async () => {
    expect(await selectedAfter(71)).toBeNull();
    expect(await selectedAfter(7, 71)).toBeNull();
  });

  it('is not touched once another result is shown', async () => {
    api.locateNode.mockImplementation(async () => {
      useAppStore.setState({ resultScanId: 3, selectedId: 6, invalidation: null });
      throw new Error('scan results have changed');
    });
    await expect(selectedAfter(5)).rejects.toThrow();
    expect(useAppStore.getState()).toMatchObject({ selectedId: 6, invalidation: null });
  });
});

describe('showTrash', () => {
  it('reads the drives again on the way back, because the bin may have been emptied', async () => {
    api.listDrives.mockResolvedValue([]);
    api.openTrash.mockResolvedValue(undefined);
    await refreshDrives();
    showTrash();
    refreshDrivesOnReturn();
    await settle();
    expect(api.openTrash).toHaveBeenCalledTimes(1);
    expect(api.listDrives).toHaveBeenCalledTimes(2);
  });

  it('tells why the bin could not be shown', async () => {
    api.openTrash.mockRejectedValue('no file manager');
    showTrash();
    await settle();
    expect(useAppStore.getState().problem)
      .toEqual({ title: 'Could not open the Recycle Bin', text: 'No file manager.' });
  });
});
