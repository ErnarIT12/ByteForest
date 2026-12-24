/**
 * The keys that work in the whole window. The handler, the hints on buttons and the list of
 * shortcuts all read this one table; keys of a list, the tree or the map are handled there.
 */
import { useDupesSearch } from './dupesSearch';
import { findFiles } from './fileSearch';
import { heldBy, isCovered } from './interlock';
import { isPressed, isTypingTarget, type Chord } from './keys';
import { useNavHistory } from './navHistory';
import { usePalette } from './paletteModel';
import { requestQuit } from './quit';
import { chooseFolderAndScan, refresh } from './scanController';
import { useShortcutList } from './shortcutList';
import { useAppStore, type AppStore } from './store';
import { strings } from './strings';
import { VIEWS, openView } from './views';
import { isReloadKey } from './webviewGuard';

export type ShortcutId =
  | 'palette'
  | 'back'
  | 'forward'
  | 'up'
  | 'refresh'
  | 'folder'
  | 'find'
  | 'help'
  | 'quit'
  | AppStore['resultView'];

export interface Shortcut {
  id: ShortcutId;
  label: string;
  /** All that work; hints name the first one. */
  windows: readonly Chord[];
  mac: readonly Chord[];
  /** Works over a dialog or a menu as well. */
  always?: boolean;
  /** Works while something is typed, too. */
  typing?: boolean;
  /** Whether there is anything to do for it now. */
  applies?(): boolean;
  run(): void;
}

const everywhere = (...chords: Chord[]) => ({ windows: chords, mac: chords });
const go = (direction: 'back' | 'forward') => () => void useNavHistory.getState().step(direction);
const hasResult = () => useAppStore.getState().root !== null;

export const SHORTCUTS: readonly Shortcut[] = [
  {
    id: 'palette',
    label: strings.paletteTitle,
    ...everywhere({ key: 'k', mod: true }),
    typing: true,
    run: () => usePalette.setState({ open: true }),
  },
  {
    id: 'back',
    label: strings.back,
    windows: [{ key: 'ArrowLeft', alt: true }, { key: 'BrowserBack' }],
    mac: [{ key: '[', mod: true }, { key: 'ArrowLeft', mod: true }],
    run: go('back'),
  },
  {
    id: 'forward',
    label: strings.forward,
    windows: [{ key: 'ArrowRight', alt: true }, { key: 'BrowserForward' }],
    mac: [{ key: ']', mod: true }, { key: 'ArrowRight', mod: true }],
    run: go('forward'),
  },
  {
    id: 'up',
    label: strings.up,
    windows: [{ key: 'Backspace' }, { key: 'ArrowUp', alt: true }],
    mac: [{ key: 'ArrowUp', mod: true }, { key: 'Backspace' }],
    applies: () => useAppStore.getState().resultView === 'map',
    run: () => useAppStore.getState().goUp(),
  },
  ...VIEWS.map((view, i): Shortcut => ({
    id: view.id,
    label: view.label,
    ...everywhere({ key: String(i + 1), mod: true }),
    applies: () => !view.ofScan || hasResult(),
    run: () => openView(view.id),
  })),
  {
    id: 'find',
    label: strings.findFiles,
    ...everywhere({ key: 'f', mod: true }),
    applies: hasResult,
    run: findFiles,
  },
  { id: 'folder', label: strings.chooseFolder, ...everywhere({ key: 'o', mod: true }), run: () => void chooseFolderAndScan() },
  {
    id: 'refresh',
    label: strings.rescan,
    windows: [{ key: 'F5' }, { key: 'r', mod: true }],
    mac: [{ key: 'r', mod: true }, { key: 'F5' }],
    // A scan would end what runs.
    applies: () => !heldBy() && !useDupesSearch.getState().job,
    run: refresh,
  },
  { id: 'settings', label: strings.settings, ...everywhere({ key: ',', mod: true }), run: () => openView('settings') },
  {
    id: 'help',
    label: strings.shortcutsTitle,
    windows: [{ key: 'F1' }, { key: '/', mod: true }],
    mac: [{ key: '/', mod: true }, { key: 'F1' }],
    run: () => useShortcutList.setState({ open: true }),
  },
  {
    id: 'quit',
    label: strings.quitApp,
    ...everywhere({ key: 'q', mod: true }),
    always: true,
    typing: true,
    run: requestQuit,
  },
];

export const shortcut = (id: ShortcutId) => SHORTCUTS.find((s) => s.id === id)!;

function pressed(event: KeyboardEvent): Shortcut | undefined {
  if (isReloadKey(event)) return shortcut('refresh');
  const { isMac } = useAppStore.getState();
  return SHORTCUTS.find((s) => s[isMac ? 'mac' : 'windows'].some((chord) => isPressed(event, chord, isMac)));
}

export function handleShortcut(event: KeyboardEvent): void {
  const taken = event.defaultPrevented;
  // The web view must not reload the page, whatever else becomes of the key.
  if (isReloadKey(event)) event.preventDefault();
  if (taken || event.isComposing) return;
  const found = pressed(event);
  if (!found || (isTypingTarget(event.target) && !found.typing)) return;
  if ((isCovered() && !found.always) || found.applies?.() === false) return;
  event.preventDefault();
  if (!event.repeat) found.run();
}

/** The side buttons of a mouse go back and forward. */
export function handleMouseButton(event: MouseEvent): void {
  if (event.button !== 3 && event.button !== 4) return;
  event.preventDefault();
  if (!isCovered()) go(event.button === 3 ? 'back' : 'forward')();
}
