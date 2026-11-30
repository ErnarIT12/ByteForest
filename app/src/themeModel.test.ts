import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from './settingsModel';
import {
  ACCENTS,
  BACKGROUNDS,
  THEMES,
  accentSwatch,
  appearanceDataset,
  backgroundSwatch,
  resolveEffectiveTheme,
  resolveReducedMotion,
  resolveThemeTokens,
} from './themeModel';

describe('themeModel token resolution', () => {
  it('resolves every accent × background × theme combination to valid hex/rgb tokens', () => {
    const combos = THEMES.length * BACKGROUNDS.length * ACCENTS.length;
    expect(combos).toBe(18);

    const seenAccents = new Set<string>();
    const seenBackgrounds = new Set<string>();

    for (const theme of THEMES) {
      for (const bg of BACKGROUNDS) {
        for (const accent of ACCENTS) {
          const tokens = resolveThemeTokens(theme, bg, accent);
          expect(tokens.bg).toMatch(/^#[0-9a-f]{6}$/i);
          expect(tokens.surface).toMatch(/^#[0-9a-f]{6}$/i);
          expect(tokens['surface-raised']).toMatch(/^#[0-9a-f]{6}$/i);
          expect(tokens.sidebar).toMatch(/^#[0-9a-f]{6}$/i);
          expect(tokens.accent).toMatch(/^#[0-9a-f]{6}$/i);
          expect(tokens['accent-hover']).toMatch(/^#[0-9a-f]{6}$/i);
          expect(tokens['on-accent']).toMatch(/^#[0-9a-f]{6}$/i);
          expect(tokens.hover).toMatch(/^#[0-9a-f]{6}$/i);
          expect(tokens['tm-bg']).toBe(tokens.bg);
          expect(tokens['tm-discard']).toBe(tokens.text);
          expect(tokens['bar-track']).toBe(tokens['surface-raised']);
          seenAccents.add(`${theme}:${accent}:${tokens.accent}`);
          seenBackgrounds.add(`${theme}:${bg}:${tokens.bg}`);
        }
      }
    }

    // Every accent and every background variant resolves to a distinct value per theme.
    expect(seenAccents.size).toBe(THEMES.length * ACCENTS.length);
    expect(seenBackgrounds.size).toBe(THEMES.length * BACKGROUNDS.length);
  });

  it('keeps dark Neutral strictly achromatic (R === G === B)', () => {
    const neutral = resolveThemeTokens('dark', 'neutral', 'silver');
    for (const key of ['sidebar', 'bg', 'surface', 'surface-raised', 'text', 'text-2', 'text-3', 'raised-muted'] as const) {
      const hex = neutral[key];
      expect(hex.slice(1, 3), key).toBe(hex.slice(3, 5));
      expect(hex.slice(3, 5), key).toBe(hex.slice(5, 7));
    }
  });

  it('resolves system theme, reduced motion, swatches, and DOM dataset attributes', () => {
    expect(resolveEffectiveTheme('dark', false)).toBe('dark');
    expect(resolveEffectiveTheme('light', true)).toBe('light');
    expect(resolveEffectiveTheme('system', true)).toBe('dark');
    expect(resolveEffectiveTheme('system', false)).toBe('light');

    expect(resolveReducedMotion('on', false)).toBe(true);
    expect(resolveReducedMotion('off', true)).toBe(false);
    expect(resolveReducedMotion('system', true)).toBe(true);
    expect(resolveReducedMotion('system', false)).toBe(false);

    expect(accentSwatch('dark', 'copper')).toBe(resolveThemeTokens('dark', 'graphite', 'copper').accent);
    expect(backgroundSwatch('dark', 'carbon')).toBe(resolveThemeTokens('dark', 'carbon', 'silver').bg);

    expect(
      appearanceDataset(
        {
          ...DEFAULT_SETTINGS,
          theme: 'system',
          accent: 'copper',
          background: 'carbon',
          density: 'compact',
          ui_scale: 110,
          reduce_motion: 'on',
        },
        true,
        false,
      ),
    ).toEqual({
      theme: 'dark',
      accent: 'copper',
      bg: 'carbon',
      density: 'compact',
      scale: '110',
      reducedMotion: 'true',
    });
  });
});
