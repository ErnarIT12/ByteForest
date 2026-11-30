import { create } from 'zustand';
import { getSettings, setSettings as saveSettings, type Settings } from '../api';
import {
  DEFAULT_SETTINGS,
  mergeSettings,
  migrateLegacyStorage,
  normalizeSettings,
  sectionDefaultsPatch,
  type SettingsSectionId,
} from '../settingsModel';
import { strings } from '../strings';
import { appearanceDataset, resolveEffectiveTheme, resolveReducedMotion } from '../themeModel';

interface SettingsState {
  settings: Settings;
  loaded: boolean;
  loadError: string | null;
  saveError: string | null;
  systemDark: boolean;
  systemReducedMotion: boolean;
  update(patch: Partial<Settings>): Promise<void>;
  resetSection(section: SettingsSectionId, isMac?: boolean): Promise<void>;
  clearSaveError(): void;
}

let saveSeq = 0;
let listenersBound = false;

function readMediaMatch(query: string): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(query).matches;
}

function readLocalStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function removeLegacyKeys(storage: Storage | null, keys: readonly string[]): void {
  if (!storage) return;
  for (const key of keys) {
    try {
      storage.removeItem(key);
    } catch {
      /* Ignore storage removal failures. */
    }
  }
}

/** Applies the resolved theme, accent, background, density, scale, and motion attributes to `<html>`. */
export function applyAppearanceToDocument(
  settings: Settings,
  systemDark: boolean,
  systemReduced: boolean,
): void {
  if (typeof document === 'undefined') return;
  const ds = appearanceDataset(settings, systemDark, systemReduced);
  const el = document.documentElement;
  el.dataset.theme = ds.theme;
  el.dataset.accent = ds.accent;
  el.dataset.bg = ds.bg;
  el.dataset.density = ds.density;
  el.dataset.scale = ds.scale;
  el.dataset.reducedMotion = ds.reducedMotion;
}

export const useSettingsStore = create<SettingsState>()((set, get) => ({
  settings: DEFAULT_SETTINGS,
  loaded: false,
  loadError: null,
  saveError: null,
  systemDark: readMediaMatch('(prefers-color-scheme: dark)'),
  systemReducedMotion: readMediaMatch('(prefers-reduced-motion: reduce)'),

  update: async (patch) => {
    const seq = ++saveSeq;
    const { settings: previous, systemDark, systemReducedMotion } = get();
    const next = normalizeSettings(mergeSettings(previous, patch));
    set({ settings: next, saveError: null });
    applyAppearanceToDocument(next, systemDark, systemReducedMotion);
    try {
      await saveSettings(next);
    } catch (error) {
      if (seq === saveSeq) {
        set({ settings: previous, saveError: strings.settingsSaveFailed(String(error)) });
        applyAppearanceToDocument(previous, get().systemDark, get().systemReducedMotion);
      } else {
        set({ saveError: strings.settingsSaveFailed(String(error)) });
      }
    }
  },

  resetSection: async (section, isMac = false) => {
    const patch = sectionDefaultsPatch(section, isMac);
    if (Object.keys(patch).length === 0) return;
    await get().update(patch);
  },

  clearSaveError: () => set({ saveError: null }),
}));

/** Loads `settings.json`, runs one-time `localStorage` migration, and tracks OS media queries. */
export function initializeSettings(): Promise<void> {
  const systemDark = readMediaMatch('(prefers-color-scheme: dark)');
  const systemReduced = readMediaMatch('(prefers-reduced-motion: reduce)');
  useSettingsStore.setState({ systemDark, systemReducedMotion: systemReduced });
  applyAppearanceToDocument(useSettingsStore.getState().settings, systemDark, systemReduced);

  if (!listenersBound && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    listenersBound = true;
    const darkMq = window.matchMedia('(prefers-color-scheme: dark)');
    const motionMq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncMedia = () => {
      const nextDark = darkMq.matches;
      const nextReduced = motionMq.matches;
      useSettingsStore.setState({ systemDark: nextDark, systemReducedMotion: nextReduced });
      applyAppearanceToDocument(useSettingsStore.getState().settings, nextDark, nextReduced);
    };
    darkMq.addEventListener('change', syncMedia);
    motionMq.addEventListener('change', syncMedia);
  }

  return loadSettingsFromBackend();
}

export async function loadSettingsFromBackend(): Promise<void> {
  const seqBefore = saveSeq;
  try {
    const raw = await getSettings();
    // If the user already edited a setting before initial load returned, keep their live edit.
    if (saveSeq !== seqBefore) return;
    const normalized = normalizeSettings(raw);
    const storage = readLocalStorage();
    const migration = migrateLegacyStorage(normalized, storage);
    const { systemDark, systemReducedMotion } = useSettingsStore.getState();
    useSettingsStore.setState({
      settings: migration.settings,
      loaded: true,
      loadError: null,
    });
    applyAppearanceToDocument(migration.settings, systemDark, systemReducedMotion);
    if (migration.changed) {
      try {
        await saveSettings(migration.settings);
        removeLegacyKeys(storage, migration.keysToRemove);
      } catch {
        /* Leave legacy keys intact so migration retries on the next launch. */
      }
    } else if (migration.keysToRemove.length > 0) {
      removeLegacyKeys(storage, migration.keysToRemove);
    }
  } catch {
    useSettingsStore.setState({ loaded: true, loadError: strings.settingsLoadFailed });
  }
}

/** Resets store state for unit tests. */
export function resetSettingsStore(initial: Partial<Settings> = {}): void {
  saveSeq = 0;
  const settings = normalizeSettings({ ...DEFAULT_SETTINGS, ...initial });
  useSettingsStore.setState({
    settings,
    loaded: true,
    loadError: null,
    saveError: null,
    systemDark: false,
    systemReducedMotion: false,
  });
}

// Granular selector hooks

export const useEffectiveTheme = () =>
  useSettingsStore((s) => resolveEffectiveTheme(s.settings.theme, s.systemDark));

export const useReducedMotion = () =>
  useSettingsStore((s) => resolveReducedMotion(s.settings.reduce_motion, s.systemReducedMotion));

export const useAccent = () => useSettingsStore((s) => s.settings.accent);
export const useBackground = () => useSettingsStore((s) => s.settings.background);
export const useMapPalette = () => useSettingsStore((s) => s.settings.map_palette);
export const useDensity = () => useSettingsStore((s) => s.settings.density);
export const useUiScale = () => useSettingsStore((s) => s.settings.ui_scale);
export const useOverviewRefreshSecs = () => useSettingsStore((s) => s.settings.overview_refresh_secs);
export const useOverviewPauseHidden = () => useSettingsStore((s) => s.settings.overview_pause_hidden);
export const useIncludeHiddenDefault = () => useSettingsStore((s) => s.settings.include_hidden_by_default);
