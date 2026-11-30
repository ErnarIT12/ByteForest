import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getSettings, setSettings, type Settings } from '../api';
import { DEFAULT_SETTINGS, LEGACY_APPEARANCE_KEY } from '../settingsModel';
import { initializeSettings, resetSettingsStore, useSettingsStore } from './useSettings';

vi.mock('../api', () => ({ getSettings: vi.fn(), setSettings: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  resetSettingsStore();
});
afterEach(() => vi.unstubAllGlobals());

describe('settings persistence', () => {
  it('merges edits made during startup with stored preferences', async () => {
    useSettingsStore.setState({ loaded: false });
    let resolveRead!: (settings: Settings) => void;
    const read = new Promise<Settings>((resolve) => { resolveRead = resolve; });
    vi.mocked(getSettings).mockReturnValue(read);
    const startup = initializeSettings();
    const edit = useSettingsStore.getState().update({ accent: 'brass' });
    expect(setSettings).not.toHaveBeenCalled();
    resolveRead({ ...DEFAULT_SETTINGS, exclusions: ['*.tmp'] });
    await Promise.all([startup, edit]);
    expect(getSettings).toHaveBeenCalledTimes(1);
    expect(setSettings).toHaveBeenCalledWith({ ...DEFAULT_SETTINGS, exclusions: ['*.tmp'], accent: 'brass' });
    expect(useSettingsStore.getState().loaded).toBe(true);
  });

  it('serializes rapid updates and rolls back to the last successful write', async () => {
    let finish!: () => void;
    const first = new Promise<void>((resolve) => { finish = resolve; });
    vi.mocked(setSettings).mockReturnValueOnce(first)
      .mockRejectedValueOnce('disk full').mockRejectedValueOnce('disk full');
    const { update } = useSettingsStore.getState();
    const edits = [update({ theme: 'light' }), update({ accent: 'brass' }), update({ density: 'compact' })];
    await Promise.resolve();
    expect(setSettings).toHaveBeenCalledTimes(1);
    finish();
    await Promise.all(edits);
    expect(setSettings).toHaveBeenCalledTimes(3);
    expect(useSettingsStore.getState().settings).toEqual({ ...DEFAULT_SETTINGS, theme: 'light' });
    expect(useSettingsStore.getState().saveError).toContain('disk full');
  });

  it('migrates once, removing legacy keys only after persistence succeeds', async () => {
    const values = new Map([[LEGACY_APPEARANCE_KEY, 'light']]);
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      removeItem: (key: string) => values.delete(key),
    });
    useSettingsStore.setState({ loaded: false });
    vi.mocked(getSettings).mockResolvedValue(DEFAULT_SETTINGS);
    vi.mocked(setSettings).mockRejectedValueOnce('disk full');
    await initializeSettings();
    expect(values.size).toBe(1);
    await useSettingsStore.getState().update({ accent: 'brass' });
    expect(values.size).toBe(0);
    expect(setSettings).toHaveBeenLastCalledWith({ ...DEFAULT_SETTINGS, legacy_preferences_migrated: true, theme: 'light', accent: 'brass' });
    await initializeSettings();
    expect(setSettings).toHaveBeenCalledTimes(2);
  });

  it('preserves the settings file when reading fails', async () => {
    useSettingsStore.setState({ loaded: false });
    vi.mocked(getSettings).mockRejectedValue('unavailable');
    await useSettingsStore.getState().update({ theme: 'light' });
    expect(setSettings).not.toHaveBeenCalled();
    expect(useSettingsStore.getState().loadError).toBeTruthy();
  });
});
