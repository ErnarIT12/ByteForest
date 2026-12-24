import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  LEGACY_APPEARANCE_KEY,
  LEGACY_COLOR_MODE_KEY,
  MAX_EXCLUSIONS,
  MAX_EXCLUSION_LENGTH,
  addExclusion,
  isSectionDefault,
  mergeSettings,
  migrateLegacyStorage,
  normalizeAutoSnapshotKeep,
  normalizeOverviewRefreshSecs,
  normalizeSettings,
  normalizeUiScale,
  removeExclusion,
  sectionDefaultsPatch,
  treeRowHeight,
} from './settingsModel';

describe('addExclusion', () => {
  it('trims and appends', () => {
    expect(addExclusion(['a'], '  node_modules ')).toEqual({ ok: true, list: ['a', 'node_modules'] });
  });

  it('rejects blank input', () => {
    expect(addExclusion([], '   ')).toEqual({ ok: false, reason: 'empty' });
  });

  it('keeps the list when the pattern is already there', () => {
    expect(addExclusion(['a', 'b'], 'a')).toEqual({ ok: true, list: ['a', 'b'] });
  });

  it('enforces the length and count limits', () => {
    expect(addExclusion([], 'x'.repeat(MAX_EXCLUSION_LENGTH + 1))).toEqual({ ok: false, reason: 'tooLong' });
    expect(addExclusion([], 'x'.repeat(MAX_EXCLUSION_LENGTH)).ok).toBe(true);
    const full = Array.from({ length: MAX_EXCLUSIONS }, (_, i) => `p${i}`);
    expect(addExclusion(full, 'new')).toEqual({ ok: false, reason: 'tooMany' });
    expect(addExclusion(full, 'p3').ok).toBe(true);
  });
});

describe('removeExclusion', () => {
  it('drops only the given pattern', () => {
    expect(removeExclusion(['a', 'b', 'c'], 'b')).toEqual(['a', 'c']);
  });
});

describe('mergeSettings', () => {
  it('keeps the fields the change did not touch', () => {
    const current = {
      ...DEFAULT_SETTINGS,
      always_elevated: true,
      exclusions: ['*.tmp'],
      auto_snapshot_keep: 20,
      accent: 'copper' as const,
    };
    expect(mergeSettings(current, { exclusions: ['*.tmp', 'x'] })).toEqual({
      ...current,
      exclusions: ['*.tmp', 'x'],
    });
    expect(mergeSettings(current, { auto_snapshot_keep: 0 })).toEqual({
      ...current,
      auto_snapshot_keep: 0,
    });
  });
});

describe('normalizeSettings', () => {
  it('fills every missing field with defaults', () => {
    expect(normalizeSettings({})).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings({ always_elevated: true }).always_elevated).toBe(true);
  });

  it('keeps every way to color the map', () => {
    for (const mode of ['depth', 'category', 'age']) {
      expect(normalizeSettings({ map_color_mode: mode }).map_color_mode).toBe(mode);
    }
  });

  it('sanitizes malformed enums, booleans, exclusions, and out-of-range numbers', () => {
    const clean = normalizeSettings({
      theme: 'blue',
      accent: 'neon',
      background: 'midnight',
      map_palette: 'rainbow',
      map_color_mode: 'random',
      density: 'huge',
      ui_scale: 500,
      reduce_motion: 'always',
      always_elevated: 'yes',
      exclusions: ['  node_modules  ', '', 'node_modules', 42, 'x'.repeat(300)],
      include_hidden_by_default: 1,
      auto_snapshot_keep: 99,
      overview_refresh_secs: 30,
      overview_pause_hidden: 'no',
      confirm_before_trash: null,
    });
    expect(clean).toEqual({
      ...DEFAULT_SETTINGS,
      ui_scale: 125,
      exclusions: ['node_modules'],
      auto_snapshot_keep: 50,
      overview_refresh_secs: 5,
    });
  });

  it('clamps and snaps numeric settings cleanly', () => {
    expect(normalizeSettings({ auto_snapshot_keep: 0 }).auto_snapshot_keep).toBe(0);
    expect(normalizeSettings({ auto_snapshot_keep: 99 }).auto_snapshot_keep).toBe(50);
    expect(normalizeSettings({ auto_snapshot_keep: -3 }).auto_snapshot_keep).toBe(0);
    expect(normalizeSettings({ auto_snapshot_keep: 2.5 }).auto_snapshot_keep).toBe(10);
    expect(normalizeAutoSnapshotKeep('5')).toBe(10);

    expect(normalizeUiScale(40)).toBe(90);
    expect(normalizeUiScale(90)).toBe(90);
    expect(normalizeUiScale(100)).toBe(100);
    expect(normalizeUiScale(110)).toBe(110);
    expect(normalizeUiScale(125)).toBe(125);
    expect(normalizeUiScale(250)).toBe(125);
    expect(normalizeUiScale('110')).toBe(100);
    expect(normalizeUiScale(105.5)).toBe(100);

    expect(normalizeOverviewRefreshSecs(0)).toBe(1);
    expect(normalizeOverviewRefreshSecs(1)).toBe(1);
    expect(normalizeOverviewRefreshSecs(2)).toBe(2);
    expect(normalizeOverviewRefreshSecs(3)).toBe(2);
    expect(normalizeOverviewRefreshSecs(4)).toBe(5);
    expect(normalizeOverviewRefreshSecs(60)).toBe(5);
    expect(normalizeOverviewRefreshSecs('2')).toBe(2);
  });
});

describe('migrateLegacyStorage', () => {
  const makeStorage = (entries: Record<string, string>) => ({
    getItem: (key: string) => (key in entries ? entries[key] : null),
  });

  it('migrates legacy theme and treemap color mode when settings still hold defaults', () => {
    const result = migrateLegacyStorage(
      DEFAULT_SETTINGS,
      makeStorage({
        [LEGACY_APPEARANCE_KEY]: 'light',
        [LEGACY_COLOR_MODE_KEY]: 'category',
      }),
    );
    expect(result.changed).toBe(true);
    expect(result.settings.theme).toBe('light');
    expect(result.settings.map_color_mode).toBe('category');
    expect(result.keysToRemove).toEqual([LEGACY_APPEARANCE_KEY, LEGACY_COLOR_MODE_KEY]);
  });

  it('preserves non-default settings already saved in settings.json while still flagging legacy keys for cleanup', () => {
    const loaded = { ...DEFAULT_SETTINGS, theme: 'system' as const, map_color_mode: 'category' as const };
    const result = migrateLegacyStorage(
      loaded,
      makeStorage({
        [LEGACY_APPEARANCE_KEY]: 'light',
        [LEGACY_COLOR_MODE_KEY]: 'depth',
      }),
    );
    expect(result.changed).toBe(true);
    expect(result.settings).toEqual({ ...loaded, legacy_preferences_migrated: true });
    expect(result.keysToRemove).toEqual([LEGACY_APPEARANCE_KEY, LEGACY_COLOR_MODE_KEY]);
  });

  it('keeps a later reset even when the webview could not remove a migrated key', () => {
    const storage = makeStorage({ [LEGACY_APPEARANCE_KEY]: 'light' });
    const migrated = migrateLegacyStorage(DEFAULT_SETTINGS, storage).settings;
    const reset = { ...migrated, theme: DEFAULT_SETTINGS.theme };
    expect(migrateLegacyStorage(reset, storage)).toEqual({
      settings: reset, changed: false, keysToRemove: [LEGACY_APPEARANCE_KEY],
    });
  });

  it('ignores invalid legacy values and handles missing or throwing storage gracefully', () => {
    const bad = migrateLegacyStorage(
      DEFAULT_SETTINGS,
      makeStorage({ [LEGACY_APPEARANCE_KEY]: 'neon', [LEGACY_COLOR_MODE_KEY]: 'rainbow' }),
    );
    expect(bad.changed).toBe(true);
    expect(bad.settings).toEqual({ ...DEFAULT_SETTINGS, legacy_preferences_migrated: true });
    expect(bad.keysToRemove).toEqual([LEGACY_APPEARANCE_KEY, LEGACY_COLOR_MODE_KEY]);

    expect(migrateLegacyStorage(DEFAULT_SETTINGS, null)).toEqual({
      settings: DEFAULT_SETTINGS,
      changed: false,
      keysToRemove: [],
    });

    const throwing = {
      getItem: () => {
        throw new Error('denied');
      },
    };
    expect(migrateLegacyStorage(DEFAULT_SETTINGS, throwing)).toEqual({
      settings: DEFAULT_SETTINGS,
      changed: false,
      keysToRemove: [],
    });
  });
});

describe('section resets and treeRowHeight', () => {
  it('identifies modified sections and produces exact section reset patches', () => {
    expect(isSectionDefault(DEFAULT_SETTINGS, 'appearance')).toBe(true);
    expect(isSectionDefault(DEFAULT_SETTINGS, 'scanning')).toBe(true);
    expect(isSectionDefault(DEFAULT_SETTINGS, 'snapshots')).toBe(true);
    expect(isSectionDefault(DEFAULT_SETTINGS, 'overview')).toBe(true);
    expect(isSectionDefault(DEFAULT_SETTINGS, 'cleanup')).toBe(true);

    const custom = { ...DEFAULT_SETTINGS, accent: 'copper' as const, overview_refresh_secs: 5 as const };
    expect(isSectionDefault(custom, 'appearance')).toBe(false);
    expect(isSectionDefault(custom, 'overview')).toBe(false);
    expect(isSectionDefault(custom, 'snapshots')).toBe(true);

    const resetAppearance = mergeSettings(custom, sectionDefaultsPatch('appearance'));
    expect(isSectionDefault(resetAppearance, 'appearance')).toBe(true);
    expect(resetAppearance.overview_refresh_secs).toBe(5);
  });

  it('computes scaled tree row heights on comfortable and compact densities', () => {
    expect(treeRowHeight('comfortable', 100)).toBe(32);
    expect(treeRowHeight('compact', 100)).toBe(28);
    expect(treeRowHeight('comfortable', 90)).toBe(29);
    expect(treeRowHeight('comfortable', 125)).toBe(40);
    expect(treeRowHeight('compact', 125)).toBe(35);
  });
});
