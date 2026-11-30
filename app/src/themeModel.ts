/**
 * Pure theme, accent, background ramp, and DOM dataset resolution.
 * Every color token here mirrors the shipped `:root` selectors in `styles.css`.
 */
import type {
  AccentPreference,
  BackgroundPreference,
  ReduceMotion,
  Settings,
  ThemePreference,
} from './api';
import { mixSrgb } from './contrast';
import type { Theme } from './metals';

export const THEMES: readonly Theme[] = ['light', 'dark'];
export const ACCENTS: readonly AccentPreference[] = ['silver', 'copper', 'brass'];
export const BACKGROUNDS: readonly BackgroundPreference[] = ['graphite', 'carbon', 'neutral'];

export interface BackgroundTokens {
  sidebar: string;
  bg: string;
  surface: string;
  'surface-raised': string;
  border: string;
  'border-strong': string;
  text: string;
  'text-2': string;
  'text-3': string;
  'raised-muted': string;
  positive: string;
  danger: string;
  warning: string;
  'danger-text': string;
  'delta-grow': string;
  'delta-shrink': string;
  'bar-fill': string;
  'tm-hover-fill': string;
}

export interface AccentTokens {
  accent: string;
  'accent-hover': string;
  'on-accent': string;
  'focus-ring': string;
}

export interface ResolvedThemeTokens extends BackgroundTokens, AccentTokens {
  hover: string;
  pressed: string;
  'tm-bg': string;
  'tm-hover-line': string;
  'tm-discard': string;
  'tm-sel-inner': string;
  'bar-track': string;
}

export const BACKGROUND_TOKENS: Record<Theme, Record<BackgroundPreference, BackgroundTokens>> = {
  light: {
    graphite: {
      sidebar: '#eceef1',
      bg: '#f3f4f6',
      surface: '#ffffff',
      'surface-raised': '#e9ebef',
      border: 'rgb(22 24 28 / 9%)',
      'border-strong': 'rgb(22 24 28 / 14%)',
      text: '#16181c',
      'text-2': '#4a4e57',
      'text-3': '#6b6f78',
      'raised-muted': '#60646e',
      positive: '#16a34a',
      danger: '#dc2626',
      warning: '#b7791f',
      'danger-text': '#bd2020',
      'delta-grow': '#935e17',
      'delta-shrink': '#127638',
      'bar-fill': 'rgb(29 32 38 / 56%)',
      'tm-hover-fill': 'rgb(22 24 28 / 5%)',
    },
    carbon: {
      sidebar: '#eaedf1',
      bg: '#f1f4f7',
      surface: '#fbfcfd',
      'surface-raised': '#e6ebf0',
      border: 'rgb(20 24 30 / 9%)',
      'border-strong': 'rgb(20 24 30 / 15%)',
      text: '#14181d',
      'text-2': '#474c55',
      'text-3': '#676d77',
      'raised-muted': '#5b616b',
      positive: '#16a34a',
      danger: '#dc2626',
      warning: '#b0731b',
      'danger-text': '#b91e1e',
      'delta-grow': '#915c16',
      'delta-shrink': '#117336',
      'bar-fill': 'rgb(24 30 38 / 56%)',
      'tm-hover-fill': 'rgb(20 24 30 / 5%)',
    },
    neutral: {
      sidebar: '#f0efe9',
      bg: '#f5f4f0',
      surface: '#fdfdfc',
      'surface-raised': '#eceae4',
      border: 'rgb(28 26 22 / 9%)',
      'border-strong': 'rgb(28 26 22 / 14%)',
      text: '#1a1917',
      'text-2': '#4f4c47',
      'text-3': '#6c6861',
      'raised-muted': '#605c55',
      positive: '#16a34a',
      danger: '#dc2626',
      warning: '#b0731b',
      'danger-text': '#b91e1e',
      'delta-grow': '#915c16',
      'delta-shrink': '#117336',
      'bar-fill': 'rgb(36 33 28 / 56%)',
      'tm-hover-fill': 'rgb(26 25 23 / 5%)',
    },
  },
  dark: {
    graphite: {
      sidebar: '#0e0f11',
      bg: '#131417',
      surface: '#18191c',
      'surface-raised': '#212327',
      border: 'rgb(236 237 240 / 8%)',
      'border-strong': 'rgb(236 237 240 / 12%)',
      text: '#ececee',
      'text-2': '#a4a6ac',
      'text-3': '#86888e',
      'raised-muted': '#93959b',
      positive: '#4cc38a',
      danger: '#e5484d',
      warning: '#d9a441',
      'danger-text': '#f36468',
      'delta-grow': '#d9a441',
      'delta-shrink': '#4cc38a',
      'bar-fill': 'rgb(230 232 236 / 45%)',
      'tm-hover-fill': 'rgb(236 237 240 / 5%)',
    },
    carbon: {
      sidebar: '#060708',
      bg: '#0a0b0d',
      surface: '#101114',
      'surface-raised': '#181a1e',
      border: 'rgb(236 237 240 / 8%)',
      'border-strong': 'rgb(236 237 240 / 13%)',
      text: '#ececee',
      'text-2': '#a4a6ac',
      'text-3': '#86888e',
      'raised-muted': '#93959b',
      positive: '#4cc38a',
      danger: '#e5484d',
      warning: '#d9a441',
      'danger-text': '#f36468',
      'delta-grow': '#d9a441',
      'delta-shrink': '#4cc38a',
      'bar-fill': 'rgb(230 232 236 / 45%)',
      'tm-hover-fill': 'rgb(236 237 240 / 5%)',
    },
    neutral: {
      sidebar: '#0f0f0f',
      bg: '#141414',
      surface: '#191919',
      'surface-raised': '#222222',
      border: 'rgb(238 238 238 / 8%)',
      'border-strong': 'rgb(238 238 238 / 12%)',
      text: '#ededed',
      'text-2': '#a6a6a6',
      'text-3': '#888888',
      'raised-muted': '#959595',
      positive: '#4cc38a',
      danger: '#e5484d',
      warning: '#d9a441',
      'danger-text': '#f36468',
      'delta-grow': '#d9a441',
      'delta-shrink': '#4cc38a',
      'bar-fill': 'rgb(232 232 232 / 45%)',
      'tm-hover-fill': 'rgb(237 237 237 / 5%)',
    },
  },
};

export const ACCENT_TOKENS: Record<Theme, Record<AccentPreference, AccentTokens>> = {
  light: {
    silver: {
      accent: '#1d2026',
      'accent-hover': '#16181c',
      'on-accent': '#ffffff',
      'focus-ring': '#3a3e46',
    },
    copper: {
      accent: '#8b3f22',
      'accent-hover': '#733219',
      'on-accent': '#ffffff',
      'focus-ring': '#8b3f22',
    },
    brass: {
      accent: '#6a5817',
      'accent-hover': '#564711',
      'on-accent': '#ffffff',
      'focus-ring': '#6a5817',
    },
  },
  dark: {
    silver: {
      accent: '#e6e8ec',
      'accent-hover': '#ececee',
      'on-accent': '#121316',
      'focus-ring': '#c9ccd2',
    },
    copper: {
      accent: '#d69375',
      'accent-hover': '#e2a78c',
      'on-accent': '#121316',
      'focus-ring': '#c88465',
    },
    brass: {
      accent: '#cbb96b',
      'accent-hover': '#d8c882',
      'on-accent': '#121316',
      'focus-ring': '#baa85c',
    },
  },
};

/** Resolves all CSS semantic color tokens for an `(accent, background, theme)` triple. */
export function resolveThemeTokens(
  theme: Theme,
  background: BackgroundPreference,
  accent: AccentPreference,
): ResolvedThemeTokens {
  const bg = BACKGROUND_TOKENS[theme][background];
  const acc = ACCENT_TOKENS[theme][accent];
  return {
    ...bg,
    ...acc,
    hover: mixSrgb(bg.text, bg.surface, 5),
    pressed: bg['surface-raised'],
    'tm-bg': bg.bg,
    'tm-hover-line': bg.text,
    'tm-discard': bg.text,
    'tm-sel-inner': bg.surface,
    'bar-track': bg['surface-raised'],
  };
}

/** Resolves `'system'` theme preference using the OS dark-mode flag. */
export function resolveEffectiveTheme(preference: ThemePreference, systemDark: boolean): Theme {
  if (preference === 'system') return systemDark ? 'dark' : 'light';
  return preference;
}

/** Resolves `'system'` motion preference using the OS reduced-motion flag. */
export function resolveReducedMotion(preference: ReduceMotion, systemReduced: boolean): boolean {
  if (preference === 'on') return true;
  if (preference === 'off') return false;
  return systemReduced;
}

export interface AppearanceDataset {
  theme: Theme;
  accent: AccentPreference;
  bg: BackgroundPreference;
  density: Settings['density'];
  scale: string;
  reducedMotion: 'true' | 'false';
}

/** Root `data-*` attributes applied to `document.documentElement`. */
export function appearanceDataset(
  settings: Pick<Settings, 'theme' | 'accent' | 'background' | 'density' | 'ui_scale' | 'reduce_motion'>,
  systemDark: boolean,
  systemReduced: boolean,
): AppearanceDataset {
  return {
    theme: resolveEffectiveTheme(settings.theme, systemDark),
    accent: settings.accent,
    bg: settings.background,
    density: settings.density,
    scale: String(settings.ui_scale),
    reducedMotion: resolveReducedMotion(settings.reduce_motion, systemReduced) ? 'true' : 'false',
  };
}

/** Swatch color used beside each Accent choice in Settings. */
export function accentSwatch(theme: Theme, accent: AccentPreference): string {
  return ACCENT_TOKENS[theme][accent].accent;
}

/** Swatch color used beside each Background choice in Settings. */
export function backgroundSwatch(theme: Theme, background: BackgroundPreference): string {
  return BACKGROUND_TOKENS[theme][background].bg;
}
