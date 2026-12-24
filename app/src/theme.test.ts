/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { AGE_LIMITS } from './age';
import type { AccentPreference, BackgroundPreference } from './api';
import { contrastRatio, mixSrgb } from './contrast';
import type { DiffTone } from './diffMarks';
import {
  CATEGORIES,
  FOLDER_METALS,
  MAP_PALETTES,
  ageColor,
  categoryColor,
  diffColor,
  fadedColor,
  labelColors,
  treemapColor,
  type Role,
  type Theme,
} from './metals';
import { ACCENTS, BACKGROUNDS, THEMES, resolveThemeTokens } from './themeModel';

// Read the shipped CSS tokens so contrast assertions always exercise real values.
const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');

function tokensForSelector(selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  if (!match) throw new Error(`Missing CSS selector block: ${selector}`);
  return Object.fromEntries(
    Array.from(match[1].matchAll(/--([\w-]+):\s*([^;]+);/g), (m) => [m[1], m[2].trim()]),
  );
}

/** Mimics the exact cascade order in `styles.css` for any `(theme, bg, accent)` triple. */
function rawTokensFor(
  theme: Theme,
  background: BackgroundPreference = 'graphite',
  accent: AccentPreference = 'silver',
): Record<string, string> {
  const merged: Record<string, string> = { ...tokensForSelector(':root') };
  if (theme === 'light') {
    if (background !== 'graphite') Object.assign(merged, tokensForSelector(`:root[data-bg="${background}"]`));
    if (accent !== 'silver') Object.assign(merged, tokensForSelector(`:root[data-accent="${accent}"]`));
  } else {
    Object.assign(merged, tokensForSelector(':root[data-theme="dark"]'));
    if (background !== 'graphite') {
      Object.assign(merged, tokensForSelector(`:root[data-theme="dark"][data-bg="${background}"]`));
    }
    if (accent !== 'silver') {
      Object.assign(merged, tokensForSelector(`:root[data-theme="dark"][data-accent="${accent}"]`));
    }
  }
  return merged;
}

const toHex = (r: number, g: number, b: number) =>
  `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;

/** Resolves CSS token aliases, `color-mix(in srgb, ...)`, and `rgb(r g b / a%)` over a backdrop. */
function resolveCssToken(
  tokens: Record<string, string>,
  tokenOrExpr: string,
  backdrop?: string,
): string {
  const expr = tokens[tokenOrExpr] ?? tokenOrExpr;
  const alias = /^var\(--([\w-]+)\)$/.exec(expr);
  if (alias) return resolveCssToken(tokens, alias[1], backdrop);

  const mix = /^color-mix\(in srgb,\s*var\(--([\w-]+)\)\s+(\d+(?:\.\d+)?)%,\s*var\(--([\w-]+)\)\)$/.exec(expr);
  if (mix) {
    return mixSrgb(
      resolveCssToken(tokens, mix[1]),
      resolveCssToken(tokens, mix[3]),
      Number(mix[2]),
    );
  }

  const rgba = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*\/\s*(\d+(?:\.\d+)?)%\s*\)$/.exec(expr);
  if (rgba) {
    if (!backdrop) throw new Error(`Backdrop required to composite translucent color: ${expr}`);
    const fg = toHex(Number(rgba[1]), Number(rgba[2]), Number(rgba[3]));
    return mixSrgb(fg, backdrop, Number(rgba[4]));
  }

  return expr;
}

const tok = (
  theme: Theme,
  name: string,
  backdrop?: string,
  background: BackgroundPreference = 'graphite',
  accent: AccentPreference = 'silver',
) => resolveCssToken(rawTokensFor(theme, background, accent), name, backdrop);

const settingsCss = readFileSync(new URL('./settings.css', import.meta.url), 'utf8');

function resetInk(disabled: boolean) {
  const selector = disabled ? '.settings-reset:disabled' : '.settings-reset';
  const rule = settingsCss.split(selector + ' {')[1].split('}')[0];
  expect(Number(rule.match(/opacity: ([\d.]+)/)?.[1] ?? 1)).toBe(1);
  return rule.match(/color: var\(--([\w-]+)\)/)![1];
}

describe('contrastRatio', () => {
  it('computes known ratios', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1);
    expect(contrastRatio('#777777', '#777777')).toBeCloseTo(1, 5);
  });
});

describe('mixSrgb', () => {
  it('blends like color-mix in srgb', () => {
    expect(mixSrgb('#000000', '#ffffff', 50)).toBe('#808080');
    expect(mixSrgb('#ff0000', '#0000ff', 0)).toBe('#0000ff');
    expect(mixSrgb('#ff0000', '#0000ff', 100)).toBe('#ff0000');
    expect(mixSrgb('#a62839', '#f6f7f9', 14)).toBe('#ebdade');
  });
});

describe('themeModel stays in sync with shipped styles.css', () => {
  for (const theme of THEMES) {
    for (const bg of BACKGROUNDS) {
      for (const accent of ACCENTS) {
        it(`${theme}/${bg}/${accent} CSS tokens match themeModel`, () => {
          const cssTokens = rawTokensFor(theme, bg, accent);
          const model = resolveThemeTokens(theme, bg, accent);
          for (const key of [
            'sidebar',
            'bg',
            'surface',
            'surface-raised',
            'text',
            'text-2',
            'text-3',
            'raised-muted',
            'accent',
            'accent-hover',
            'on-accent',
            'focus-ring',
            'warning',
            'danger',
            'danger-text',
            'delta-grow',
            'delta-shrink',
            'hover',
          ] as const) {
            expect(resolveCssToken(cssTokens, key), key).toBe(model[key]);
          }
        });
      }
    }
  }
});

const surfaceTokens = ['sidebar', 'bg', 'surface', 'surface-raised'] as const;

describe('brand theme contrast across all accent × background × theme combinations', () => {
  for (const theme of THEMES) {
    for (const bg of BACKGROUNDS) {
      for (const accent of ACCENTS) {
        const label = `${theme}/${bg}/${accent}`;
        const t = (name: string, backdrop?: string) => tok(theme, name, backdrop, bg, accent);

        it(`${label} inks and accent meet AA on all four surfaces`, () => {
          for (const surfaceName of surfaceTokens) {
            const surface = t(surfaceName);
            const mutedToken =
              surfaceName === 'sidebar' || surfaceName === 'surface-raised' ? 'raised-muted' : 'text-3';
            for (const inkName of ['text', 'text-2', mutedToken, 'accent'] as const) {
              const ink = t(inkName);
              expect(
                contrastRatio(ink, surface),
                `${label} --${inkName} (${ink}) on --${surfaceName} (${surface})`,
              ).toBeGreaterThanOrEqual(4.5);
            }
          }
        });

        it(`${label} buttons, focus ring, and title bar labels meet contrast`, () => {
          const pairs: [string, string, string, number][] = [
            ['primary button (--on-accent on --accent)', t('on-accent'), t('accent'), 4.5],
            ['primary button hover (--on-accent on --accent-hover)', t('on-accent'), t('accent-hover'), 4.5],
            ['secondary button (--text on --surface-raised)', t('text'), t('surface-raised'), 4.5],
            ['secondary button hover (--text on --hover)', t('text'), t('hover'), 4.5],
            ['title bar (--text on --bg)', t('text'), t('bg'), 4.5],
            ['caption button hover (--text on --hover)', t('text'), t('hover'), 4.5],
            ['close button hover (--on-accent on --danger)', t('on-accent'), t('danger'), 4.5],
            ['reset text', t(resetInk(false)), t('surface'), 4.5],
            ['disabled reset text', t(resetInk(true)), t('surface'), 4.5],
            ['focus ring on surface', t('focus-ring'), t('surface'), 3],
            ['focus ring on raised', t('focus-ring'), t('surface-raised'), 3],
          ];
          for (const [what, fg, bgHex, min] of pairs) {
            expect(contrastRatio(fg, bgHex), `${label} ${what} (${fg} on ${bgHex})`).toBeGreaterThanOrEqual(min);
          }
        });
      }
    }
  }
});

describe('treemap and map palette label contrast across all palettes', () => {
  const roles: Role[] = ['file', 'header', 'dirFill'];
  for (const palette of MAP_PALETTES) {
    for (const theme of THEMES) {
      for (const role of roles) {
        it(`${palette} ${theme} ${role} labels meet AA for every slot and depth`, () => {
          for (let slot = 0; slot < FOLDER_METALS.length; slot += 1) {
            for (let depth = 1; depth <= 12; depth += 1) {
              const fill = treemapColor(theme, slot, depth, role, palette);
              const label = labelColors(fill);
              expect(
                contrastRatio(fill, label.main),
                `${palette} ${FOLDER_METALS[slot]} d${depth} ${fill} main`,
              ).toBeGreaterThanOrEqual(4.5);
              expect(
                contrastRatio(fill, label.sub),
                `${palette} ${FOLDER_METALS[slot]} d${depth} ${fill} sub`,
              ).toBeGreaterThanOrEqual(4.5);
            }
          }
        });
      }

      it(`${palette} ${theme} category fills meet AA for every file type`, () => {
        for (const category of [...CATEGORIES, null]) {
          const fill = categoryColor(theme, category, 'file', palette);
          const label = labelColors(fill);
          expect(
            contrastRatio(fill, label.main),
            `${palette} ${category ?? 'other'} ${fill} main`,
          ).toBeGreaterThanOrEqual(4.5);
          expect(
            contrastRatio(fill, label.sub),
            `${palette} ${category ?? 'other'} ${fill} sub`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      });
    }
  }
});

describe('steps of age across all palettes and backgrounds', () => {
  const ages = Array.from({ length: AGE_LIMITS.length + 1 }, (_, step) => step);
  for (const palette of MAP_PALETTES) {
    for (const theme of THEMES) {
      const steps = ages.map((step) => ageColor(theme, step, 'file', palette));

      it(`${palette} ${theme} labels meet AA on every step, and on what has no age`, () => {
        const neutral = (['file', 'header', 'dirFill'] as const).map((role) => ageColor(theme, null, role, palette));
        for (const fill of [...steps, ...neutral]) {
          const label = labelColors(fill);
          expect(contrastRatio(fill, label.main), `${fill} main`).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(fill, label.sub), `${fill} sub`).toBeGreaterThanOrEqual(4.5);
        }
      });

      it(`${palette} ${theme} steps stand out more with age, and all of them more than folders`, () => {
        for (const bg of BACKGROUNDS) {
          const map = tok(theme, 'tm-bg', undefined, bg);
          // From the background: a folder, a file without a date, then the steps of age.
          const ladder = [ageColor(theme, null, 'dirFill', palette), ageColor(theme, null, 'file', palette), ...steps]
            .map((fill) => contrastRatio(fill, map));
          ladder.slice(1).forEach((contrast, i) => {
            // A step of 1.2 is about what the eye needs to tell two tiles apart that do not touch.
            const least = i === 0 ? 1.1 : 1.2;
            expect(contrast / ladder[i], `${bg} ${i}`).toBeGreaterThanOrEqual(least);
          });
        }
      });
    }
  }
});

const DIFF_TONES: readonly DiffTone[] = ['grown', 'added', 'shrunk'];

describe('diff colors across all palettes and backgrounds', () => {
  const roles: Role[] = ['file', 'header', 'dirFill'];
  for (const palette of MAP_PALETTES) {
    for (const theme of THEMES) {
      it(`${palette} ${theme} labels meet AA for every diff tone and unchanged tiles`, () => {
        for (const role of roles) {
          for (const tone of [...DIFF_TONES, null] as const) {
            const fill = diffColor(theme, tone, role, palette);
            const label = labelColors(fill);
            expect(contrastRatio(fill, label.main), `${palette} ${tone ?? 'unchanged'} ${role} ${fill} main`).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(fill, label.sub), `${palette} ${tone ?? 'unchanged'} ${role} ${fill} sub`).toBeGreaterThanOrEqual(4.5);
          }
        }
      });

      it(`${palette} ${theme} tones stand out from faded tiles and unchanged neutrals`, () => {
        const neutral = diffColor(theme, null, 'file', palette);
        for (const bg of BACKGROUNDS) {
          const map = tok(theme, 'tm-bg', undefined, bg);
          const faded = fadedColor(theme, 'file', palette, map);
          for (const tone of DIFF_TONES) {
            const fill = diffColor(theme, tone, 'file', palette);
            expect(contrastRatio(fill, faded), `${bg} ${tone} vs faded`).toBeGreaterThanOrEqual(1.4);
            expect(contrastRatio(fill, neutral), `${bg} ${tone} vs neutral`).toBeGreaterThan(1.15);
          }
        }
      });
    }
  }
});

describe('what the legend singles out across all palettes and backgrounds', () => {
  for (const palette of MAP_PALETTES) {
    for (const theme of THEMES) {
      it(`${palette} ${theme} stands out from all that fades, whose labels still meet AA`, () => {
        for (const bg of BACKGROUNDS) {
          const map = tok(theme, 'tm-bg', undefined, bg);
          const faded = (role: Role) => fadedColor(theme, role, palette, map);
          for (const category of CATEGORIES) {
            const fill = categoryColor(theme, category, 'file', palette);
            for (const role of ['file', 'dirFill', 'header'] as const) {
              // The least, on light Monochrome, is small, but only what is singled out is named as well.
              expect(contrastRatio(fill, faded(role)), `${bg} ${category} ${role}`).toBeGreaterThanOrEqual(1.13);
            }
          }
          for (let step = 0; step <= AGE_LIMITS.length; step += 1) {
            expect(contrastRatio(ageColor(theme, step, 'file', palette), faded('file')), `${bg} ${step}`).toBeGreaterThanOrEqual(1.4);
          }
          // A folder keeps its name, and what is selected its marks.
          const name = labelColors(faded('header'));
          expect(contrastRatio(faded('header'), name.main)).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(faded('header'), name.sub)).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(faded('file'), tok(theme, 'tm-discard', undefined, bg))).toBeGreaterThanOrEqual(3);
        }
      });
    }
  }
});

describe('snapshot change, danger, sidebar, and platter ring contrast across backgrounds', () => {
  for (const theme of THEMES) {
    for (const bg of BACKGROUNDS) {
      const label = `${theme}/${bg}`;
      const t = (name: string, backdrop?: string) => tok(theme, name, backdrop, bg, 'silver');

      it(`${label} delta and danger tokens meet AA on surfaces and tinted banners`, () => {
        const surface = t('surface');
        const raised = t('surface-raised');
        const hover = t('hover');
        const danger = t('danger');
        const dangerText = t('danger-text');
        const surfaces = [
          ['surface', surface],
          ['bg', t('bg')],
          ['sidebar', t('sidebar')],
          ['surface-raised', raised],
          ['hover', hover],
        ] as const;

        for (const inkName of ['delta-grow', 'delta-shrink'] as const) {
          const ink = t(inkName);
          for (const [sn, sv] of surfaces) {
            expect(contrastRatio(ink, sv), `${label} ${inkName} on ${sn}`).toBeGreaterThanOrEqual(4.5);
          }
          expect(contrastRatio(ink, labelColors(ink).main), `${label} ${inkName} pill`).toBeGreaterThanOrEqual(4.5);
        }

        for (const [what, background] of [
          ['surface', surface],
          ['hover', hover],
          ['raised', raised],
          ['error banner', mixSrgb(danger, surface, 10)],
          ['duplicate warning', mixSrgb(danger, surface, 14)],
        ] as const) {
          expect(contrastRatio(dangerText, background), `${label} danger-text on ${what}`).toBeGreaterThanOrEqual(4.5);
        }
      });

      it(`${label} sidebar hover, usage bars, and platter rings meet contrast`, () => {
        const text = t('text');
        const text2 = t('text-2');
        const raisedMuted = t('raised-muted');
        const sidebar = t('sidebar');
        const surface = t('surface');
        const raised = t('surface-raised');
        const hover = t('hover');
        const warning = t('warning');

        const sidebarHover = mixSrgb(text, sidebar, 5);
        for (const row of [hover, sidebarHover, raised]) {
          for (const ink of [text, text2, raisedMuted]) {
            expect(contrastRatio(ink, row), `${label} ${ink} on ${row}`).toBeGreaterThanOrEqual(4.5);
          }
        }
        const current = t('current');
        expect(contrastRatio(current, sidebar), `${label} chosen place`).toBeGreaterThanOrEqual(1.1);
        for (const ink of [text, text2]) {
          expect(contrastRatio(ink, current), `${label} ${ink} on the chosen place`).toBeGreaterThanOrEqual(4.5);
        }
        for (const row of [sidebar, current, t('bg'), surface, raised]) {
          const barTrack = t('bar-track', row);
          expect(contrastRatio(barTrack, row), `${label} track on ${row}`).toBeGreaterThanOrEqual(1.2);
          expect(contrastRatio(t('bar-fill', barTrack), barTrack), `${label} bar on ${row}`).toBeGreaterThanOrEqual(3);
        }
        expect(contrastRatio(warning, surface), `${label} warning on surface`).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(warning, raised), `${label} warning on raised`).toBeGreaterThanOrEqual(3);

        for (const accent of ACCENTS) {
          const usedArc = tok(theme, 'text', undefined, bg, accent);
          expect(contrastRatio(usedArc, surface), `${label}/${accent} arc on surface`).toBeGreaterThanOrEqual(3);
          expect(contrastRatio(usedArc, raised), `${label}/${accent} arc on raised`).toBeGreaterThanOrEqual(3);
        }
      });
    }
  }
});

describe('Discard Pile marker contrast across all palettes and backgrounds', () => {
  for (const theme of THEMES) {
    for (const bg of BACKGROUNDS) {
      for (const palette of MAP_PALETTES) {
        it(`${theme}/${bg}/${palette} marker meets 3:1 on every treemap fill`, () => {
          const marker = tok(theme, 'tm-discard', undefined, bg, 'silver');
          const roles: Role[] = ['file', 'dirFill'];
          for (const role of roles) {
            for (let slot = 0; slot < FOLDER_METALS.length; slot += 1) {
              for (let depth = 1; depth <= 12; depth += 1) {
                const fill = treemapColor(theme, slot, depth, role, palette);
                expect(contrastRatio(marker, fill), `${theme}/${bg}/${palette} ${role} ${fill}`).toBeGreaterThanOrEqual(3);
              }
            }
            for (const step of [0, 1, 2, 3, 4, null]) {
              const fill = ageColor(theme, step, role, palette);
              expect(contrastRatio(marker, fill), `${theme}/${bg}/${palette} ${role} age ${step} ${fill}`).toBeGreaterThanOrEqual(3);
            }
            for (const tone of [...DIFF_TONES, null] as const) {
              const fill = diffColor(theme, tone, role, palette);
              expect(contrastRatio(marker, fill), `${theme}/${bg}/${palette} ${role} diff ${tone} ${fill}`).toBeGreaterThanOrEqual(3);
            }
            for (const category of [...CATEGORIES, null]) {
              const fill = categoryColor(theme, category, role, palette);
              expect(
                contrastRatio(marker, fill),
                `${theme}/${bg}/${palette} ${role} ${category} ${fill}`,
              ).toBeGreaterThanOrEqual(3);
            }
          }
        });
      }
    }
  }
});
