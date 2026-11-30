/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { contrastRatio, mixSrgb } from './contrast';
import {
  CATEGORIES,
  FOLDER_METALS,
  categoryColor,
  labelColors,
  treemapColor,
  type Role,
  type Theme,
} from './metals';

// Read the shipped CSS tokens so contrast assertions always exercise real values.
const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');
const tokensIn = (block: string) =>
  Object.fromEntries(Array.from(block.matchAll(/--([\w-]+):\s*([^;]+);/g), (m) => [m[1], m[2].trim()]));

const rawTokens: Record<Theme, Record<string, string>> = {
  light: tokensIn(css.split(':root {')[1].split('}')[0]),
  dark: {
    ...tokensIn(css.split(':root {')[1].split('}')[0]),
    ...tokensIn(css.split(':root[data-theme="dark"] {')[1].split('}')[0]),
  },
};

const toHex = (r: number, g: number, b: number) =>
  `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;

/** Resolves CSS token aliases, `color-mix(in srgb, ...)`, and `rgb(r g b / a%)` over a backdrop. */
function resolveColor(theme: Theme, tokenOrExpr: string, backdrop?: string): string {
  const expr = rawTokens[theme][tokenOrExpr] ?? tokenOrExpr;
  const alias = /^var\(--([\w-]+)\)$/.exec(expr);
  if (alias) return resolveColor(theme, alias[1], backdrop);

  const mix = /^color-mix\(in srgb,\s*var\(--([\w-]+)\)\s+(\d+(?:\.\d+)?)%,\s*var\(--([\w-]+)\)\)$/.exec(expr);
  if (mix) {
    return mixSrgb(
      resolveColor(theme, mix[1]),
      resolveColor(theme, mix[3]),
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

const tok = (theme: Theme, name: string, backdrop?: string) => resolveColor(theme, name, backdrop);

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

const surfaceTokens = ['sidebar', 'bg', 'surface', 'surface-raised'] as const;

describe('brand theme contrast', () => {
  for (const theme of ['light', 'dark'] as const) {
    for (const surfaceName of surfaceTokens) {
      const surface = tok(theme, surfaceName);
      const mutedToken =
        surfaceName === 'sidebar' || surfaceName === 'surface-raised' ? 'raised-muted' : 'text-3';
      for (const inkName of ['text', 'text-2', mutedToken, 'accent'] as const) {
        const ink = tok(theme, inkName);
        it(`${theme} --${inkName} (${ink}) on --${surfaceName} (${surface}) meets AA`, () => {
          expect(contrastRatio(ink, surface)).toBeGreaterThanOrEqual(4.5);
        });
      }
    }
  }
});

describe('button, accent and title bar label contrast', () => {
  for (const theme of ['light', 'dark'] as const) {
    const pairs: [what: string, label: string, background: string][] = [
      ['primary button (--on-accent on --accent)', tok(theme, 'on-accent'), tok(theme, 'accent')],
      ['primary button hover (--on-accent on --text)', tok(theme, 'on-accent'), tok(theme, 'text')],
      ['secondary button (--text on --surface-raised)', tok(theme, 'text'), tok(theme, 'surface-raised')],
      ['secondary button hover (--text on --hover)', tok(theme, 'text'), tok(theme, 'hover')],
      ['title bar (--text on --bg)', tok(theme, 'text'), tok(theme, 'bg')],
      ['caption button hover (--text on --hover)', tok(theme, 'text'), tok(theme, 'hover')],
      ['close button hover (--on-accent on --danger)', tok(theme, 'on-accent'), tok(theme, 'danger')],
    ];
    for (const [what, label, background] of pairs) {
      it(`${theme} ${what} (${label} on ${background}) meets AA`, () => {
        expect(contrastRatio(label, background)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
});

describe('treemap label contrast', () => {
  const themes: Theme[] = ['light', 'dark'];
  const roles: Role[] = ['file', 'header', 'dirFill'];
  for (const theme of themes) {
    for (const role of roles) {
      it(`${theme} ${role} labels meet AA for every metal and depth`, () => {
        for (let slot = 0; slot < FOLDER_METALS.length; slot += 1) {
          for (let depth = 1; depth <= 12; depth += 1) {
            const fill = treemapColor(theme, slot, depth, role);
            const label = labelColors(fill);
            expect(contrastRatio(fill, label.main), `${FOLDER_METALS[slot]} d${depth} ${fill} main`).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(fill, label.sub), `${FOLDER_METALS[slot]} d${depth} ${fill} sub`).toBeGreaterThanOrEqual(4.5);
          }
        }
      });
    }

    it(`${theme} category fills meet AA for every file type`, () => {
      for (const category of [...CATEGORIES, null]) {
        const fill = categoryColor(theme, category, 'file');
        const label = labelColors(fill);
        expect(contrastRatio(fill, label.main), `${category ?? 'other'} ${fill} main`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(fill, label.sub), `${category ?? 'other'} ${fill} sub`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});

describe('metals palette contrast', () => {
  for (const theme of ['light', 'dark'] as const) {
    FOLDER_METALS.forEach((metal, slot) => {
      it(`${theme} ${metal} labels meet AA across file, header and dirFill roles`, () => {
        for (const role of ['file', 'header', 'dirFill'] as const) {
          const fill = treemapColor(theme, slot, 1, role);
          const { main, sub } = labelColors(fill);
          expect(contrastRatio(fill, main), `${theme} ${metal} ${role} main`).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(fill, sub), `${theme} ${metal} ${role} sub`).toBeGreaterThanOrEqual(4.5);
        }
      });
    });
  }
});

describe('snapshot change colour contrast', () => {
  for (const theme of ['light', 'dark'] as const) {
    const surfaces: [string, string][] = [
      ['surface', tok(theme, 'surface')],
      ['bg', tok(theme, 'bg')],
      ['sidebar', tok(theme, 'sidebar')],
      ['surface-raised', tok(theme, 'surface-raised')],
      ['hover', tok(theme, 'hover')],
    ];
    for (const inkName of ['delta-grow', 'delta-shrink'] as const) {
      const ink = tok(theme, inkName);
      for (const [surfaceName, surface] of surfaces) {
        it(`${theme} --${inkName} (${ink}) on ${surfaceName} (${surface}) meets AA`, () => {
          expect(contrastRatio(ink, surface)).toBeGreaterThanOrEqual(4.5);
        });
      }
    }
  }
});

describe('danger colour contrast', () => {
  for (const theme of ['light', 'dark'] as const) {
    const ink = tok(theme, 'danger-text');
    const danger = tok(theme, 'danger');
    const surface = tok(theme, 'surface');
    const raised = tok(theme, 'surface-raised');
    const hover = tok(theme, 'hover');
    const backgrounds: [string, string][] = [
      ['surface (btn.danger and menu item)', surface],
      ['hover (btn.danger and menu item hover)', hover],
      ['surface-raised', raised],
      ['error banner (10% danger over surface)', mixSrgb(danger, surface, 10)],
      ['duplicate warning (14% danger over surface)', mixSrgb(danger, surface, 14)],
    ];
    for (const [what, background] of backgrounds) {
      it(`${theme} --danger-text (${ink}) on ${what} (${background}) meets AA`, () => {
        expect(contrastRatio(ink, background)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
});

describe('sidebar and flat panel contrast', () => {
  for (const theme of ['light', 'dark'] as const) {
    const text = tok(theme, 'text');
    const text2 = tok(theme, 'text-2');
    const text3 = tok(theme, 'text-3');
    const raisedMuted = tok(theme, 'raised-muted');
    const accent = tok(theme, 'accent');
    const sidebar = tok(theme, 'sidebar');
    const bg = tok(theme, 'bg');
    const surface = tok(theme, 'surface');
    const raised = tok(theme, 'surface-raised');
    const hover = tok(theme, 'hover');
    const barTrack = tok(theme, 'bar-track');
    const barFill = tok(theme, 'bar-fill', barTrack);

    it(`${theme} text on the selected row (${raised}) meets AA`, () => {
      for (const ink of [text, text2, raisedMuted, accent]) {
        expect(contrastRatio(ink, raised), `${ink} on ${raised}`).toBeGreaterThanOrEqual(4.5);
      }
    });

    it(`${theme} sidebar text on hovered rows meets AA`, () => {
      const sidebarHover = mixSrgb(text, sidebar, 5);
      for (const row of [hover, sidebarHover]) {
        for (const ink of [text, text2, raisedMuted]) {
          expect(contrastRatio(ink, row), `${ink} on ${row}`).toBeGreaterThanOrEqual(4.5);
        }
      }
      expect(contrastRatio(raisedMuted, sidebar)).toBeGreaterThanOrEqual(4.5);
    });

    it(`${theme} text on raised strips and the switch track meets AA`, () => {
      for (const ink of [text, text2, raisedMuted]) {
        expect(contrastRatio(ink, raised), `${ink} on raised`).toBeGreaterThanOrEqual(4.5);
      }
      for (const ink of [text, text2, text3]) {
        expect(contrastRatio(ink, surface), `${ink} on surface`).toBeGreaterThanOrEqual(4.5);
      }
    });

    it(`${theme} usage meter fill (${barFill}) is visible on its track (${barTrack})`, () => {
      expect(contrastRatio(barFill, barTrack)).toBeGreaterThanOrEqual(3);
    });

    it(`${theme} accent indicators stand out from every page surface`, () => {
      for (const page of [sidebar, bg, surface]) {
        expect(contrastRatio(accent, page), `${accent} on ${page}`).toBeGreaterThanOrEqual(3);
      }
    });
  }
});

describe('Discard Pile marker contrast', () => {
  for (const theme of ['light', 'dark'] as const) {
    it(`${theme} marker meets 3:1 on every treemap fill`, () => {
      const marker = tok(theme, 'tm-discard');
      const roles: Role[] = ['file', 'dirFill'];
      for (const role of roles) {
        for (let slot = 0; slot < FOLDER_METALS.length; slot += 1) {
          for (let depth = 1; depth <= 12; depth += 1) {
            const fill = treemapColor(theme, slot, depth, role);
            expect(contrastRatio(marker, fill), `${role} ${fill}`).toBeGreaterThanOrEqual(3);
          }
        }
        for (const category of [...CATEGORIES, null]) {
          const fill = categoryColor(theme, category, role);
          expect(contrastRatio(marker, fill), `${role} ${category} ${fill}`).toBeGreaterThanOrEqual(3);
        }
      }
    });

    it(`${theme} dock text on hovered and pressed rows meets AA`, () => {
      const text = tok(theme, 'text');
      const text2 = tok(theme, 'text-2');
      const muted = tok(theme, 'raised-muted');
      for (const [state, row] of [
        ['hover', tok(theme, 'hover')],
        ['pressed', tok(theme, 'pressed')],
      ] as const) {
        for (const ink of [text, text2, muted]) {
          expect(contrastRatio(ink, row), `${state} ${ink} on ${row}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
  }
});

describe('map change mark contrast', () => {
  for (const theme of ['light', 'dark'] as const) {
    const halo = tok(theme, 'tm-sel-inner');
    const backdrop = tok(theme, 'tm-bg');
    const raised = tok(theme, 'surface-raised');
    for (const [kind, tokenName] of [
      ['grow', 'delta-grow'],
      ['shrink', 'delta-shrink'],
    ] as const) {
      const mark = tok(theme, tokenName);
      it(`${theme} ${kind} outline keeps 3:1 against its halo, the backdrop and the legend strip`, () => {
        expect(contrastRatio(mark, halo)).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(mark, backdrop)).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(mark, raised)).toBeGreaterThanOrEqual(3);
      });
      it(`${theme} ${kind} pill text meets AA on the mark colour`, () => {
        expect(contrastRatio(mark, labelColors(mark).main)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
});

describe('platter ring contrast', () => {
  for (const theme of ['light', 'dark'] as const) {
    const surface = tok(theme, 'surface');
    const raised = tok(theme, 'surface-raised');
    const usedArc = tok(theme, 'accent');
    const warnArc = tok(theme, 'warning');
    const text = tok(theme, 'text');
    const caption = tok(theme, 'raised-muted');

    it(`${theme} used arc stands out on Overview and welcome surfaces`, () => {
      expect(contrastRatio(usedArc, surface)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(usedArc, raised)).toBeGreaterThanOrEqual(3);
    });

    it(`${theme} warning arc (>= 90% full) stands out on Overview and welcome surfaces`, () => {
      expect(contrastRatio(warnArc, surface)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(warnArc, raised)).toBeGreaterThanOrEqual(3);
    });

    it(`${theme} platter ring center readout meets AA`, () => {
      expect(contrastRatio(text, surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(text, raised)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(caption, raised)).toBeGreaterThanOrEqual(4.5);
    });
  }
});
