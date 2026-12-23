import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  nodeDetails: vi.fn(), revealNodeInFileManager: vi.fn(), openTrash: vi.fn(), listDrives: vi.fn(),
  moveNodeToTrash: vi.fn(), exportReport: vi.fn(),
}));
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), ...api }));

import type { NodeDetails } from './api';
import { refreshDrives, refreshDrivesOnReturn } from './drives';
import { openMenuOn, showTrash, useFileActions } from './fileActions';
import { useSettingsStore } from './hooks/useSettings';
import { DEFAULT_SETTINGS } from './settingsModel';
import { useAppStore } from './store';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const click = () => ({ preventDefault: vi.fn(), clientX: 5, clientY: 6 });

beforeEach(() => {
  vi.resetAllMocks();
  useFileActions.setState({ menu: null, confirm: null, notice: '' });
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
