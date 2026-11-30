import type {
  AccentPreference,
  BackgroundPreference,
  Density,
  MapColorMode,
  MapPalette,
  OverviewRefreshSecs,
  ReduceMotion,
  Settings,
  ThemePreference,
  UiScale,
} from './api';

/** Most exclusion patterns the app keeps (the backend enforces the same limits). */
export const MAX_EXCLUSIONS = 200;
/** Longest exclusion pattern, in characters. */
export const MAX_EXCLUSION_LENGTH = 260;

/** Choices of "keep last N" automatic snapshots; 0 is off. */
export const AUTO_SNAPSHOT_CHOICES = [0, 5, 10, 20, 50] as const;
export const DEFAULT_AUTO_SNAPSHOT_KEEP = 10;
export const MAX_AUTO_SNAPSHOT_KEEP = 50;

/** Supported interface sizes (percent). */
export const UI_SCALE_CHOICES: readonly UiScale[] = [90, 100, 110, 125];
export const DEFAULT_UI_SCALE: UiScale = 100;

/** Supported Overview refresh intervals (seconds). */
export const OVERVIEW_REFRESH_CHOICES: readonly OverviewRefreshSecs[] = [1, 2, 5];
export const DEFAULT_OVERVIEW_REFRESH_SECS: OverviewRefreshSecs = 2;

/** Legacy `localStorage` keys migrated into `settings.json` on first load. */
export const LEGACY_APPEARANCE_KEY = 'byteforest.appearance';
export const LEGACY_COLOR_MODE_KEY = 'byteforest.treemapColors';

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  accent: 'silver',
  background: 'graphite',
  map_palette: 'metals',
  map_color_mode: 'depth',
  density: 'comfortable',
  ui_scale: DEFAULT_UI_SCALE,
  reduce_motion: 'system',
  always_elevated: false,
  exclusions: [],
  include_hidden_by_default: false,
  auto_snapshot_keep: DEFAULT_AUTO_SNAPSHOT_KEEP,
  overview_refresh_secs: DEFAULT_OVERVIEW_REFRESH_SECS,
  overview_pause_hidden: true,
  confirm_before_trash: true,
};

export type AddResult =
  | { ok: true; list: string[] }
  | { ok: false; reason: 'empty' | 'tooLong' | 'tooMany' };

/**
 * Adds a pattern to the list: trimmed, ignored when blank, unchanged when already present.
 * Rejects patterns over the length limit and lists over the size limit.
 */
export function addExclusion(list: readonly string[], text: string): AddResult {
  const pattern = text.trim();
  if (pattern === '') return { ok: false, reason: 'empty' };
  if (Array.from(pattern).length > MAX_EXCLUSION_LENGTH) return { ok: false, reason: 'tooLong' };
  if (list.includes(pattern)) return { ok: true, list: [...list] };
  if (list.length >= MAX_EXCLUSIONS) return { ok: false, reason: 'tooMany' };
  return { ok: true, list: [...list, pattern] };
}

/** The list without `pattern`. */
export const removeExclusion = (list: readonly string[], pattern: string): string[] =>
  list.filter((p) => p !== pattern);

/**
 * The full settings object to save after changing some fields. `set_settings` replaces the
 * whole file, so a change must never be sent without the fields it did not touch.
 */
export const mergeSettings = (current: Settings, patch: Partial<Settings>): Settings => ({
  ...current,
  ...patch,
});

export function normalizeTheme(value: unknown): ThemePreference {
  return value === 'dark' || value === 'light' || value === 'system' ? value : DEFAULT_SETTINGS.theme;
}

export function normalizeAccent(value: unknown): AccentPreference {
  return value === 'silver' || value === 'copper' || value === 'brass' ? value : DEFAULT_SETTINGS.accent;
}

export function normalizeBackground(value: unknown): BackgroundPreference {
  return value === 'graphite' || value === 'carbon' || value === 'neutral'
    ? value
    : DEFAULT_SETTINGS.background;
}

export function normalizeMapPalette(value: unknown): MapPalette {
  return value === 'metals' || value === 'monochrome' || value === 'high_contrast'
    ? value
    : DEFAULT_SETTINGS.map_palette;
}

export function normalizeMapColorMode(value: unknown): MapColorMode {
  return value === 'depth' || value === 'category' ? value : DEFAULT_SETTINGS.map_color_mode;
}

export function normalizeDensity(value: unknown): Density {
  return value === 'comfortable' || value === 'compact' ? value : DEFAULT_SETTINGS.density;
}

export function normalizeReduceMotion(value: unknown): ReduceMotion {
  return value === 'system' || value === 'on' || value === 'off' ? value : DEFAULT_SETTINGS.reduce_motion;
}

/** Snaps any integer into the supported interface scale steps; junk falls back to 100. */
export function normalizeUiScale(value: unknown): UiScale {
  if (typeof value !== 'number' || !Number.isInteger(value)) return DEFAULT_UI_SCALE;
  if (value < 95) return 90;
  if (value < 105) return 100;
  if (value < 118) return 110;
  return 125;
}

/** Snaps any integer into the supported Overview polling intervals; junk falls back to 2. */
export function normalizeOverviewRefreshSecs(value: unknown): OverviewRefreshSecs {
  if (typeof value !== 'number' || !Number.isInteger(value)) return DEFAULT_OVERVIEW_REFRESH_SECS;
  if (value <= 1) return 1;
  if (value <= 3) return 2;
  return 5;
}

/** A usable count (an integer in 0..=50); anything else falls back to the default. */
export function normalizeAutoSnapshotKeep(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) return DEFAULT_AUTO_SNAPSHOT_KEEP;
  return Math.max(0, Math.min(MAX_AUTO_SNAPSHOT_KEEP, value));
}

function normalizeExclusions(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || Array.from(trimmed).length > MAX_EXCLUSION_LENGTH || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= MAX_EXCLUSIONS) break;
  }
  return out;
}

/** Settings from the backend with every field present and valid, whatever an older file contained. */
export function normalizeSettings(s: Partial<Settings> | Record<string, unknown> | null | undefined): Settings {
  const raw = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
  return {
    theme: normalizeTheme(raw.theme),
    accent: normalizeAccent(raw.accent),
    background: normalizeBackground(raw.background),
    map_palette: normalizeMapPalette(raw.map_palette),
    map_color_mode: normalizeMapColorMode(raw.map_color_mode),
    density: normalizeDensity(raw.density),
    ui_scale: normalizeUiScale(raw.ui_scale),
    reduce_motion: normalizeReduceMotion(raw.reduce_motion),
    always_elevated: typeof raw.always_elevated === 'boolean' ? raw.always_elevated : false,
    exclusions: normalizeExclusions(raw.exclusions),
    include_hidden_by_default:
      typeof raw.include_hidden_by_default === 'boolean' ? raw.include_hidden_by_default : false,
    auto_snapshot_keep: normalizeAutoSnapshotKeep(raw.auto_snapshot_keep),
    overview_refresh_secs: normalizeOverviewRefreshSecs(raw.overview_refresh_secs),
    overview_pause_hidden:
      typeof raw.overview_pause_hidden === 'boolean' ? raw.overview_pause_hidden : true,
    confirm_before_trash:
      typeof raw.confirm_before_trash === 'boolean' ? raw.confirm_before_trash : true,
  };
}

export interface LegacyMigration {
  settings: Settings;
  /** True when at least one setting changed and must be persisted to `settings.json`. */
  changed: boolean;
  /** Legacy `localStorage` keys found (to remove once `settings.json` has been updated). */
  keysToRemove: string[];
}

/**
 * One-time migration of appearance preferences that previously lived in `localStorage`
 * (`byteforest.appearance`, `byteforest.treemapColors`) into `settings.json`.
 * Values already customized in `settings.json` are kept; legacy keys are flagged for cleanup.
 */
export function migrateLegacyStorage(
  loaded: Settings,
  storage: Pick<Storage, 'getItem'> | null | undefined,
): LegacyMigration {
  if (!storage) return { settings: loaded, changed: false, keysToRemove: [] };
  const keysToRemove: string[] = [];
  let next = loaded;
  let changed = false;

  let legacyTheme: string | null = null;
  let legacyColorMode: string | null = null;
  try {
    legacyTheme = storage.getItem(LEGACY_APPEARANCE_KEY);
    legacyColorMode = storage.getItem(LEGACY_COLOR_MODE_KEY);
  } catch {
    return { settings: loaded, changed: false, keysToRemove: [] };
  }

  if (legacyTheme !== null) {
    keysToRemove.push(LEGACY_APPEARANCE_KEY);
    if (
      loaded.theme === DEFAULT_SETTINGS.theme &&
      (legacyTheme === 'dark' || legacyTheme === 'light' || legacyTheme === 'system') &&
      legacyTheme !== loaded.theme
    ) {
      next = { ...next, theme: legacyTheme };
      changed = true;
    }
  }

  if (legacyColorMode !== null) {
    keysToRemove.push(LEGACY_COLOR_MODE_KEY);
    if (
      loaded.map_color_mode === DEFAULT_SETTINGS.map_color_mode &&
      (legacyColorMode === 'depth' || legacyColorMode === 'category') &&
      legacyColorMode !== loaded.map_color_mode
    ) {
      next = { ...next, map_color_mode: legacyColorMode };
      changed = true;
    }
  }

  return { settings: next, changed, keysToRemove };
}

export type SettingsSectionId =
  | 'appearance'
  | 'scanning'
  | 'snapshots'
  | 'overview'
  | 'cleanup'
  | 'about';

export const SETTINGS_SECTIONS: readonly SettingsSectionId[] = [
  'appearance',
  'scanning',
  'snapshots',
  'overview',
  'cleanup',
  'about',
];

/** Default values for every user-editable setting in `section`. */
export function sectionDefaultsPatch(section: SettingsSectionId, isMac = false): Partial<Settings> {
  switch (section) {
    case 'appearance':
      return {
        theme: DEFAULT_SETTINGS.theme,
        accent: DEFAULT_SETTINGS.accent,
        background: DEFAULT_SETTINGS.background,
        map_palette: DEFAULT_SETTINGS.map_palette,
        density: DEFAULT_SETTINGS.density,
        ui_scale: DEFAULT_SETTINGS.ui_scale,
        reduce_motion: DEFAULT_SETTINGS.reduce_motion,
      };
    case 'scanning':
      return isMac
        ? {
            exclusions: [],
            include_hidden_by_default: DEFAULT_SETTINGS.include_hidden_by_default,
          }
        : {
            always_elevated: DEFAULT_SETTINGS.always_elevated,
            exclusions: [],
            include_hidden_by_default: DEFAULT_SETTINGS.include_hidden_by_default,
          };
    case 'snapshots':
      return { auto_snapshot_keep: DEFAULT_SETTINGS.auto_snapshot_keep };
    case 'overview':
      return {
        overview_refresh_secs: DEFAULT_SETTINGS.overview_refresh_secs,
        overview_pause_hidden: DEFAULT_SETTINGS.overview_pause_hidden,
      };
    case 'cleanup':
      return { confirm_before_trash: DEFAULT_SETTINGS.confirm_before_trash };
    case 'about':
      return {};
  }
}

/** Whether every setting in `section` already matches its default value. */
export function isSectionDefault(settings: Settings, section: SettingsSectionId, isMac = false): boolean {
  const defaults = sectionDefaultsPatch(section, isMac);
  for (const [k, v] of Object.entries(defaults)) {
    const cur = settings[k as keyof Settings];
    if (Array.isArray(v)) {
      if (!Array.isArray(cur) || cur.length !== v.length) return false;
    } else if (cur !== v) {
      return false;
    }
  }
  return true;
}

/** Virtualized tree row height in CSS pixels matching density and interface scale. */
export function treeRowHeight(density: Density, uiScale: UiScale): number {
  const base = density === 'compact' ? 28 : 32;
  return Math.round((base * uiScale) / 100);
}
