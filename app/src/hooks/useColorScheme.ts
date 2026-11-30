import type { ThemePreference } from '../api';
import type { Theme } from '../metals';
import { initializeSettings, useEffectiveTheme, useSettingsStore } from './useSettings';

export type Appearance = ThemePreference;

export function getAppearance(): Appearance {
  return useSettingsStore.getState().settings.theme;
}

export function initializeAppearance(): void {
  void initializeSettings();
}

export function setAppearance(value: Appearance): void {
  void useSettingsStore.getState().update({ theme: value });
}

export function useColorScheme(): Theme {
  return useEffectiveTheme();
}
