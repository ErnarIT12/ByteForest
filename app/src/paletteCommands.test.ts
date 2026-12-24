import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  startScan: vi.fn(), cancelScan: vi.fn(), openTrash: vi.fn(), quitApp: vi.fn(), pickFolder: vi.fn(),
  saveSnapshot: vi.fn(), compareWithSnapshot: vi.fn(), clearBaseline: vi.fn(), restartElevated: vi.fn(),
  locateNode: vi.fn(), moveNodeToTrash: vi.fn(), moveNodesToTrash: vi.fn(), listDrives: vi.fn(),
}));
vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), ...api }));

import type { BaselineInfo, FileMatch, NodeDetails, NodeView } from './api';
import { useDiscardPile } from './discardPile';
import { useDupesSearch } from './dupesSearch';
import { useFileActions } from './fileActions';
import { useFileSearch } from './fileSearch';
import { useSettingsStore } from './hooks/useSettings';
import { commandGroups, foundGroups, itemGroup } from './paletteCommands';
import type { PaletteGroup } from './paletteModel';
import { useAppStore } from './store';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const app = () => useAppStore.getState();
const groups = () => commandGroups(app());
const entries = (all: PaletteGroup[] = groups()) => all.flatMap((group) => group.entries);
const labels = (id: string) => groups().find((group) => group.id === id)!.entries.map(({ label }) => label);
const run = (id: string, all?: PaletteGroup[]) => entries(all).find((entry) => entry.id === id)!.run();
const update = vi.fn(async () => {});

const withResult = {
  root: { id: 0, name: 'Demo' } as NodeView, rootId: 0, resultScanId: 1, resultTarget: 'C:\\Demo',
  resultView: 'files' as const, isMac: false,
};

beforeEach(() => {
  vi.resetAllMocks();
  for (const call of Object.values(api)) call.mockResolvedValue(null);
  api.listDrives.mockResolvedValue([]);
  vi.stubGlobal('requestAnimationFrame', vi.fn());
  app().reset();
  useAppStore.setState(withResult);
  useDiscardPile.setState({ busy: false, confirming: null });
  useFileActions.setState({ menu: null, confirm: null, trashing: false, notice: '' });
  useDupesSearch.setState({ job: null });
  useSettingsStore.setState({ update });
});

describe('the commands of the palette', () => {
  it('leave out what needs a scan before there is one', () => {
    app().reset();
    expect(labels('views')).toEqual(['Overview', 'Disk map', 'Scan history', 'Settings',
      'Settings: Appearance', 'Settings: Scanning', 'Settings: Snapshots', 'Settings: Overview',
      'Settings: Cleanup', 'Settings: About']);
    expect(labels('actions')).toEqual(['Choose folder…', 'Open Recycle Bin', 'Keyboard shortcuts',
      'Theme: Graphite', 'Theme: Silver', 'Theme: System']);
  });

  it('scan the shown result again, from every view', () => {
    expect(entries().find(({ id }) => id === 'refresh')).toMatchObject({ detail: 'C:\\Demo' });
    run('refresh');
    expect(api.startScan).toHaveBeenCalledExactlyOnceWith('C:\\Demo');
  });

  it('do not scan again what a snapshot shows, nor while a move or a search runs', () => {
    const offered = () => labels('actions').includes('Refresh scan');
    useAppStore.setState({ resultSource: { kind: 'snapshot', created_unix_ms: 1 } });
    expect(offered()).toBe(false);
    useAppStore.setState({ resultSource: { kind: 'live' } });
    expect(offered()).toBe(true);
    useDiscardPile.setState({ busy: true });
    expect(offered()).toBe(false);
  });

  it('only cancel while a scan runs', () => {
    useAppStore.setState({ scanning: true });
    expect(labels('actions').slice(0, 4)).toEqual(['Find files', 'Choose folder…', 'Cancel scan', 'Open Recycle Bin']);
    run('cancel');
    expect(api.cancelScan).toHaveBeenCalledOnce();
  });

  it('show a comparison where it appears, and end one that there is', () => {
    expect(labels('actions')).not.toContain('Stop comparing');
    run('snapshot-compare');
    expect(app().resultView).toBe('history');
    expect(api.compareWithSnapshot).toHaveBeenCalledExactlyOnceWith(1);
    useAppStore.setState({ baseline: {} as BaselineInfo });
    expect(labels('actions')).toContain('Stop comparing');
  });

  it('open the map to show it in another way', () => {
    run('map-sunburst');
    expect(app()).toMatchObject({ resultView: 'map', mapView: 'sunburst' });
    useAppStore.setState({ resultView: 'files' });
    run('map-age');
    expect(app().resultView).toBe('map');
    expect(update).toHaveBeenLastCalledWith({ map_color_mode: 'age' });
  });

  it('offer Map colors: Changes only while comparing and without persisting it', () => {
    expect(entries().some(({ id }) => id === 'map-diff')).toBe(false);
    useAppStore.setState({ baseline: {} as BaselineInfo, resultView: 'files' });
    const diffEntry = entries().find(({ id }) => id === 'map-diff');
    expect(diffEntry?.label).toBe('Map colors: Changes');
    diffEntry?.run();
    expect(app().resultView).toBe('map');
    expect(update).not.toHaveBeenCalled();
  });

  it('have ids that name one entry each and can stand in the page', () => {
    useAppStore.setState({ target: 'D:\\My files', baseline: {} as BaselineInfo });
    const ids = entries().map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => /\s/.test(id))).toEqual([]);
  });

  it('neither quit, nor move anything, nor change a safeguard, whichever are run', async () => {
    useAppStore.setState({ target: 'C:\\Demo', baseline: {} as BaselineInfo });
    for (const entry of entries()) entry.run();
    await settle();
    for (const call of [api.quitApp, api.restartElevated, api.moveNodeToTrash, api.moveNodesToTrash]) {
      expect(call).not.toHaveBeenCalled();
    }
    const changed = update.mock.calls.flatMap(([patch]: unknown[]) => Object.keys(patch as object));
    expect([...new Set(changed)].sort()).toEqual(['map_color_mode', 'theme']);
  });
});

describe('what the palette does with the selected item', () => {
  const details = (more: Partial<NodeDetails> = {}) => ({
    node: { id: 7, name: 'old\u202Egnp.exe', is_dir: false }, path: 'C:\\old', has_native_path: true,
    protected: null, incomplete: false, in_cloud: false, ...more,
  }) as NodeDetails;
  const options = { isMac: false, isRoot: false, queued: false, readOnly: false, scanning: false };

  it('is named, and what cannot be done with it now is left out', () => {
    const { title, entries: all } = itemGroup(1, details(), options);
    expect(title).toBe('Selected: old[U+202E]gnp.exe');
    expect(all.map(({ label, danger }) => [label, danger])).toEqual([
      ['Show in Explorer', false], ['Copy path', false], ['Add to cleanup', false], ['Move to Recycle Bin…', true],
    ]);
    const left = (more: object, from = details()) => itemGroup(1, from, { ...options, ...more }).entries.map(({ id }) => id);
    expect(left({ scanning: true })).toEqual(['item-reveal', 'item-copy', 'item-discardAdd']);
    expect(left({ readOnly: true })).toEqual(['item-reveal', 'item-copy']);
    expect(left({}, details({ protected: 'system' }))).toEqual(['item-reveal', 'item-copy']);
  });

  it('is moved only after a question, whatever the settings say', async () => {
    const { settings } = useSettingsStore.getState();
    useSettingsStore.setState({ settings: { ...settings, confirm_before_trash: false } });
    run('item-trash', [itemGroup(1, details(), options)]);
    await settle();
    expect(api.moveNodeToTrash).not.toHaveBeenCalled();
    expect(useFileActions.getState().confirm).toMatchObject({ scanId: 1, busy: false });
    useSettingsStore.setState({ settings });
  });
});

describe('the files that the palette finds', () => {
  const match = (id: number, name: string, is_dir = false): FileMatch =>
    ({ id, name, path: `C:\\Demo\\${name}`, size: 10 * id, is_dir, modified: 0 });
  const found = {
    folders: { total: 1, total_bytes: 0, files: [match(1, 'Reports', true)] },
    files: { total: 1200, total_bytes: 0, files: [match(2, 'report.pdf'), match(3, 'Old REPORT.txt')] },
  };
  const rows = (name: string, text: string) =>
    foundGroups({ scanId: 1, name, found }, text).map(({ title, entries: all }) => [title, ...all.map(({ label }) => label)]);

  it('come with their folder and size, and with a way to all of them', () => {
    expect(rows('repor', 'repor')).toEqual([
      ['Folders', 'Reports'], ['Files', 'report.pdf', 'Old REPORT.txt', 'Show all 1,200 files'],
    ]);
    expect(foundGroups({ scanId: 1, name: 'repor', found }, 'repor')[1].entries[0]).toMatchObject({ path: 'C:\\Demo', size: 20 });
  });

  it('are narrowed until the answer to a longer text is there, without telling a number', () => {
    expect(rows('repor', 'report.')).toEqual([['Files', 'report.pdf', 'Old REPORT.txt', 'Show all files']]);
    expect(rows('repor', 'invoice')).toEqual([]);
  });

  it('stay while a letter is typed that the disk stores with its mark apart, as a Mac does', () => {
    const name = 'Мои\u0306 отче\u0308т.pdf';
    const files = { total: 1, total_bytes: 0, files: [match(5, name)] };
    const shown = (text: string) => foundGroups({ scanId: 1, name: 'мо', found: { ...found, files } }, text)
      .find(({ id }) => id === 'files')?.entries.map(({ label }) => label);
    expect(shown('Мой отчёт')).toEqual([name]);
    expect(shown('мои')).toBeUndefined();
  });

  it('open the list of all with the text that is there now', () => {
    run('all-files', foundGroups({ scanId: 1, name: 'repor', found }, 'report'));
    expect(useFileSearch.getState()).toMatchObject({ kind: 'files', name: 'report', extension: '' });
    expect(app().resultView).toBe('files');
  });

  it('are shown in the folder tree; if that fails the reason is told', async () => {
    api.locateNode.mockRejectedValue('unknown node');
    run('node-2', foundGroups({ scanId: 1, name: 'repor', found }, 'repor'));
    await settle();
    expect(api.locateNode).toHaveBeenCalledExactlyOnceWith(1, 2);
    expect(useAppStore.getState().problem?.text).toBe('Unknown node.');
  });
});
