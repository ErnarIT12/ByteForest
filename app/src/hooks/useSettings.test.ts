import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getSettings, setSettings, type LoadedSettings, type Settings } from '../api';
import { DEFAULT_SETTINGS, LEGACY_APPEARANCE_KEY } from '../settingsModel';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { initializeSettings, resetSettingsStore, useSettingsStore } from './useSettings';

vi.mock('../api', () => ({ getSettings: vi.fn(), setSettings: vi.fn() }));

const stored = (settings: Partial<Settings> = {}): LoadedSettings =>
  ({ settings: { ...DEFAULT_SETTINGS, ...settings }, damaged: false });

beforeEach(() => {
  vi.resetAllMocks();
  resetSettingsStore();
});
afterEach(() => vi.unstubAllGlobals());

describe('settings persistence', () => {
  it('merges edits made during startup with stored preferences', async () => {
    useSettingsStore.setState({ loaded: false });
    let resolveRead!: (loaded: LoadedSettings) => void;
    const read = new Promise<LoadedSettings>((resolve) => { resolveRead = resolve; });
    vi.mocked(getSettings).mockReturnValue(read);
    const startup = initializeSettings();
    const edit = useSettingsStore.getState().update({ accent: 'brass' });
    expect(setSettings).not.toHaveBeenCalled();
    resolveRead(stored({ exclusions: ['*.tmp'] }));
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
    vi.mocked(getSettings).mockResolvedValue(stored());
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
    expect(useSettingsStore.getState().loadError).toContain('unavailable');
    // The next look at Settings tries again.
    vi.mocked(getSettings).mockResolvedValue(stored({ legacy_preferences_migrated: true, theme: 'light' }));
    await initializeSettings();
    expect(useSettingsStore.getState()).toMatchObject({ loaded: true, loadError: null, settings: { theme: 'light' } });
  });

  it('replaces a damaged file and says where the old one is', async () => {
    useSettingsStore.setState({ loaded: false });
    useAppStore.getState().reset();
    vi.mocked(getSettings).mockResolvedValue(
      { settings: { ...DEFAULT_SETTINGS, legacy_preferences_migrated: true }, damaged: true });
    await initializeSettings();
    expect(setSettings).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().problem).toMatchObject({
      title: strings.settingsDamagedTitle, text: expect.stringContaining('settings.json.bad'),
    });
  });

  it('does not claim to have kept a damaged file that is still in place', async () => {
    useSettingsStore.setState({ loaded: false });
    vi.mocked(getSettings).mockResolvedValue({ settings: DEFAULT_SETTINGS, damaged: true });
    vi.mocked(setSettings).mockRejectedValue('disk full');
    await initializeSettings();
    expect(useAppStore.getState().problem?.text).not.toContain('settings.json.bad');
    expect(useSettingsStore.getState().saveError).toContain('disk full');
  });
});
