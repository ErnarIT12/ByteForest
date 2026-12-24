/**
 * What the command palette can do now. Nothing in it quits, nothing switches a safeguard off,
 * and a move to the Recycle Bin / Trash is always confirmed first.
 */
import type { FileMatch, NodeDetails } from './api';
import { fileGlyph } from './components/FileKindIcon';
import {
  ClipboardCopy,
  Copy,
  Database,
  ExternalLink,
  File,
  FileText,
  FolderOpen,
  FolderPlus,
  Keyboard,
  LayoutGrid,
  ListMinus,
  ListPlus,
  Palette,
  RefreshCw,
  Search,
  Settings,
  Square,
  Trash2,
  type LucideIcon,
} from './components/Icon';
import { buildMenuEntries, type MenuAction, type MenuOptions } from './contextMenu';
import { showTrash, useFileActions } from './fileActions';
import { openFilesNamed } from './fileSearch';
import { formatInt } from './format';
import type { PaletteFiles } from './hooks/usePaletteFiles';
import { useSettingsStore } from './hooks/useSettings';
import { NAV_ITEMS, openSettings } from './hooks/useSettingsNavigation';
import { COLOR_MODES, DIFF_COLOR_MODE, setTreemapColorMode } from './hooks/useTreemapColorMode';
import { locationsOf } from './locations';
import { folderOf, plain, spellControls } from './names';
import type { PaletteEntry, PaletteGroup } from './paletteModel';
import { openLocation, runScan, stopScan } from './scanController';
import { shortcut, type ShortcutId } from './shortcuts';
import { showNode } from './showNode';
import { compareWithFile, saveCurrentSnapshot, stopComparing } from './snapshots';
import { useAppStore, type AppStore } from './store';
import { strings } from './strings';
import { VIEWS, openView } from './views';

export type PaletteState = Pick<
  AppStore,
  | 'root' | 'resultTarget' | 'resultSource' | 'scanning' | 'baseline'
  | 'drives' | 'userFolders' | 'target' | 'isMac'
>;

/** An entry for what has a shortcut. */
function known(id: ShortcutId, icon: LucideIcon, isMac: boolean): PaletteEntry {
  const { label, run, windows, mac } = shortcut(id);
  return { id, label, icon, keys: (isMac ? mac : windows)[0], run };
}

function views({ root, isMac }: PaletteState): PaletteEntry[] {
  return [
    ...VIEWS.filter(({ ofScan }) => root !== null || !ofScan).map(({ id, icon }) => known(id, icon, isMac)),
    known('settings', Settings, isMac),
    ...NAV_ITEMS.map(({ id, label }): PaletteEntry => ({
      id: `settings-${id}`,
      label: strings.paletteSettings(label),
      words: strings.settingsWords[id],
      icon: Settings,
      quiet: true,
      run: () => openSettings(id),
    })),
  ];
}

/** What can be done with a result while no scan runs. */
function scanActions({ root, resultTarget, resultSource, baseline, isMac }: PaletteState): PaletteEntry[] {
  if (root === null) return [];
  const again: PaletteEntry[] = resultTarget !== null && resultSource.kind === 'live' && shortcut('refresh').applies?.()
    ? [{ ...known('refresh', RefreshCw, isMac), detail: resultTarget, run: () => void runScan(resultTarget) }]
    : [];
  return [
    ...again,
    { id: 'snapshot-save', label: strings.snapshotSave, icon: Database, run: () => void saveCurrentSnapshot() },
    {
      id: 'snapshot-compare',
      label: strings.snapshotCompare,
      icon: Database,
      run: () => {
        // Where the comparison appears.
        openView('history');
        void compareWithFile();
      },
    },
    ...(baseline ? [{ id: 'snapshot-stop', label: strings.snapshotStop, icon: Database, run: stopComparing }] : []),
  ];
}

/** What is chosen with a click elsewhere, and so is listed only when it is looked for. */
function appearance({ root, baseline }: PaletteState): PaletteEntry[] {
  const set = useSettingsStore.getState().update;
  const map = (id: string, label: string, choose: () => void): PaletteEntry => ({
    id, label, icon: LayoutGrid, quiet: true,
    run: () => {
      choose();
      openView('map');
    },
  });
  const theme = (value: 'dark' | 'light' | 'system', name: string): PaletteEntry => ({
    id: `theme-${value}`, label: strings.paletteTheme(name), words: strings.themeWords[value], icon: Palette, quiet: true,
    run: () => void set({ theme: value }),
  });
  const { setMapView } = useAppStore.getState();
  return [
    ...(root === null ? [] : [
      map('map-treemap', strings.paletteMap(strings.mapViewTreemap), () => setMapView('treemap')),
      map('map-sunburst', strings.paletteMap(strings.mapViewSunburst), () => setMapView('sunburst')),
      ...COLOR_MODES.map(({ mode, name }) =>
        map(`map-${mode}`, strings.paletteColors(name), () => setTreemapColorMode(mode))),
      ...(baseline === null ? [] : [
        map(`map-${DIFF_COLOR_MODE.mode}`, strings.paletteColors(DIFF_COLOR_MODE.name), () => setTreemapColorMode(DIFF_COLOR_MODE.mode)),
      ]),
    ]),
    theme('dark', strings.settingsThemeDark),
    theme('light', strings.settingsThemeLight),
    theme('system', strings.settingsThemeSystem),
  ];
}

/** Views, actions and locations. */
export function commandGroups(app: PaletteState): PaletteGroup[] {
  const { root, scanning, isMac, drives, userFolders, target } = app;
  return [
    { id: 'views', title: strings.paletteViews, entries: views(app) },
    {
      id: 'actions',
      title: strings.paletteActions,
      entries: [
        ...(root === null ? [] : [known('find', Search, isMac)]),
        known('folder', FolderPlus, isMac),
        ...(scanning ? [{ id: 'cancel', label: strings.cancelScan, icon: Square, run: stopScan }] : scanActions(app)),
        { id: 'bin', label: strings.openTrash(isMac), icon: Trash2, run: showTrash },
        known('help', Keyboard, isMac),
        ...appearance(app),
      ],
    },
    {
      id: 'locations',
      title: strings.locationsTitle,
      entries: locationsOf(drives ?? [], userFolders, target).map(({ value, name, detail, title, icon }, i) => ({
        id: `location-${i}`,
        label: name,
        ...(detail ? { detail } : { path: title }),
        words: title,
        icon,
        run: () => openLocation(value),
      })),
    },
  ];
}

const ITEM_ICONS: Partial<Record<MenuAction, LucideIcon>> = {
  open: FolderOpen,
  findDupes: Copy,
  reveal: ExternalLink,
  copy: ClipboardCopy,
  exportReport: FileText,
  discardAdd: ListPlus,
  discardRemove: ListMinus,
  trash: Trash2,
};

/** What can be done with an item of the result `scanId`, the one that is selected on the map. */
export function itemGroup(
  scanId: number,
  details: NodeDetails,
  options: MenuOptions,
): PaletteGroup {
  return {
    id: 'item',
    title: strings.paletteSelected(spellControls(details.node.name)),
    entries: buildMenuEntries(details, options).flatMap((entry) => (entry.type !== 'item' || entry.disabled ? [] : [{
      id: `item-${entry.action}`,
      label: entry.label,
      icon: ITEM_ICONS[entry.action] ?? File,
      danger: entry.danger,
      run: () => useFileActions.getState().act(entry.action, scanId, details, true),
    }])),
  };
}

/**
 * What was found for `text`. While the answer is still about an earlier text, those of its rows
 * stay that fit, and how many there are in all is not told.
 */
export function foundGroups({ scanId, name, found }: PaletteFiles, text: string): PaletteGroup[] {
  const fits = (file: FileMatch) => name === text || plain(file.name).includes(plain(text));
  return (['folders', 'files'] as const).map((kind): PaletteGroup => {
    const { files: listed, total } = found[kind];
    const files = listed.filter(fits);
    return {
      id: kind,
      title: strings.searchKinds[kind],
      entries: [
        ...files.map((file): PaletteEntry => ({
          id: `node-${file.id}`,
          label: file.name,
          path: folderOf(file.path),
          size: file.size,
          icon: fileGlyph(file.name, file.is_dir),
          run: () => void showNode(scanId, file.id)
            .catch((error: unknown) => useAppStore.getState().reportProblem(strings.showItemFailed, error)),
        })),
        ...(files.length > 0 && total > listed.length ? [{
          id: `all-${kind}`,
          label: strings.paletteAll(name === text ? formatInt(total) : '', kind === 'folders'),
          icon: Search,
          run: () => openFilesNamed(text, kind),
        }] : []),
      ],
    };
  }).filter(({ entries }) => entries.length > 0);
}
