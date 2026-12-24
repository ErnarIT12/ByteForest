import type { FileCategory, MapPalette } from './api';
import { contrastRatio, mixSrgb } from './contrast';
import type { DiffTone } from './diffMarks';

export type Theme = 'light' | 'dark';
export type Role = 'file' | 'dirFill' | 'dirStroke' | 'header';

const metals = {
  steel:    { dark: '#4e6275', light: '#b9c5d1' },
  copper:   { dark: '#8a5642', light: '#ddb5a4' },
  brass:    { dark: '#7c7444', light: '#d5cea1' },
  bronze:   { dark: '#7d6448', light: '#d8c4aa' },
  pewter:   { dark: '#5a6b62', light: '#c1cdc5' },
  slate:    { dark: '#5d5a72', light: '#c8c5d8' },
  gunmetal: { dark: '#4a4d55', light: '#c3c6cb' },
  titanium: { dark: '#6b7079', light: '#ccd0d6' },
} as const;

type Metal = keyof typeof metals;

type PaletteTable = Record<Metal, { readonly dark: string; readonly light: string }>;

/** Silver-only luminance steps for the Monochrome disk map palette. */
const monochrome: PaletteTable = {
  steel:    { dark: '#6d717a', light: '#b6bac2' },
  copper:   { dark: '#52565e', light: '#cfd2d8' },
  brass:    { dark: '#61656e', light: '#bec2ca' },
  bronze:   { dark: '#454850', light: '#d8dbe0' },
  pewter:   { dark: '#595d66', light: '#b1b5bd' },
  slate:    { dark: '#4b4e57', light: '#c9cdd4' },
  gunmetal: { dark: '#676b74', light: '#c3c6ce' },
  titanium: { dark: '#3f4249', light: '#d3d6dc' },
};

/** Colorblind-safe Okabe-Ito hues toned to sit comfortably on the dark and light ramps. */
const highContrast: PaletteTable = {
  steel:    { dark: '#2b6490', light: '#a8c7e0' },
  copper:   { dark: '#a34824', light: '#e5b5a2' },
  brass:    { dark: '#826c1d', light: '#ded29e' },
  bronze:   { dark: '#9a5e18', light: '#e5c49b' },
  pewter:   { dark: '#24735e', light: '#a5d4c6' },
  slate:    { dark: '#7d4c76', light: '#d8bcd4' },
  gunmetal: { dark: '#4e525b', light: '#c4c7ce' },
  titanium: { dark: '#3b6f86', light: '#b2d0dc' },
};

export const MAP_PALETTES: readonly MapPalette[] = ['metals', 'monochrome', 'high_contrast'];

const PALETTE_TABLES: Record<MapPalette, PaletteTable> = {
  metals,
  monochrome,
  high_contrast: highContrast,
};

/**
 * Copper for the age of files, from what changed lately to what has not for years: the older,
 * the more it stands out from the background, dark or light. The steps are equally far apart in
 * lightness, and every one leaves room for labels and markers (see `theme.test.ts`).
 */
const AGE_COPPER: Record<MapPalette, Record<Theme, readonly string[]>> = {
  metals: {
    dark: ['#5a3d31', '#714b3b', '#895945', '#a06951', '#b7795e'],
    light: ['#d2a592', '#c49079', '#b57b62', '#a5674d', '#935539'],
  },
  monochrome: {
    dark: ['#3f424a', '#50535b', '#61646c', '#73767e', '#858890'],
    light: ['#b1b4bc', '#9ea1a9', '#8b8e96', '#797c84', '#62656d'],
  },
  high_contrast: {
    dark: ['#6c351e', '#864122', '#a24c26', '#bc5a2d', '#d56939'],
    light: ['#e2a085', '#d98765', '#cd6f46', '#be5829', '#a6491c'],
  },
};

/** Folders and files without a date while colors tell the age: nearer to the background than any step. */
const AGELESS: Record<Theme, string> = { dark: '#33363b', light: '#c3c6cb' };

/** Snapshot-comparison fills: warm amber/copper for growth, green/sage for shrinkage. */
const DIFF_COLORS: Record<MapPalette, Record<DiffTone, Record<Theme, string>>> = {
  metals: {
    added: { dark: '#806424', light: '#c2aa70' },
    grown: { dark: '#995338', light: '#ca947f' },
    shrunk: { dark: '#2f6e52', light: '#83b89c' },
  },
  monochrome: {
    added: { dark: '#7c808a', light: '#999da7' },
    grown: { dark: '#60646e', light: '#acafb8' },
    shrunk: { dark: '#464a54', light: '#848892' },
  },
  high_contrast: {
    added: { dark: '#8a6b14', light: '#c5ae59' },
    grown: { dark: '#a84720', light: '#d68f72' },
    shrunk: { dark: '#1e755c', light: '#73b39f' },
  },
};

export const FOLDER_METALS: readonly Metal[] = [
  'steel', 'copper', 'brass', 'bronze', 'pewter', 'slate', 'gunmetal', 'titanium',
];

export const CATEGORY_METALS: Record<FileCategory, Metal> = {
  diskimage: 'steel', video: 'copper', archive: 'brass', media: 'bronze',
  codebuild: 'pewter', system: 'slate', other: 'gunmetal',
};

/** Display order of the file categories (same as `bf_core::FileCategory::ALL`). */
export const CATEGORIES: readonly FileCategory[] = [
  'video',
  'archive',
  'diskimage',
  'codebuild',
  'media',
  'system',
  'other',
];

const ROLE_OFFSET: Record<Role, number> = { file: 0, header: 12, dirFill: 22, dirStroke: 36 };

// Each depth moves toward the same neutral endpoint, preserving the parent metal.
function shade(theme: Theme, swatch: string, depth: number, role: Role): string {
  const step = Math.min(6, Math.max(0, depth - 1)) * 3;
  return mixSrgb(theme === 'dark' ? '#000000' : '#ffffff', swatch, step + ROLE_OFFSET[role]);
}

const tone = (theme: Theme, metal: Metal, depth: number, role: Role, palette: MapPalette): string =>
  shade(theme, PALETTE_TABLES[palette][metal][theme], depth, role);

export function treemapColor(
  theme: Theme,
  slot: number,
  depth: number,
  role: Role,
  palette: MapPalette = 'metals',
): string {
  return tone(theme, FOLDER_METALS[Math.max(0, slot) % FOLDER_METALS.length], depth, role, palette);
}

export function categoryColor(
  theme: Theme,
  category: FileCategory | null,
  role: Role,
  palette: MapPalette = 'metals',
): string {
  return tone(theme, CATEGORY_METALS[role === 'file' && category ? category : 'other'], 1, role, palette);
}

/** The color of a file by the step of its age (`ageStep`), or the neutral one of all that has no age. */
export function ageColor(
  theme: Theme,
  step: number | null,
  role: Role,
  palette: MapPalette = 'metals',
): string {
  if (role === 'file' && step !== null) return AGE_COPPER[palette][theme][step];
  return shade(theme, AGELESS[theme], 1, role);
}

/** The color of a tile by snapshot diff tone, or the neutral one when unchanged. */
export function diffColor(
  theme: Theme,
  tone: DiffTone | null,
  role: Role,
  palette: MapPalette = 'metals',
): string {
  return shade(theme, tone === null ? AGELESS[theme] : DIFF_COLORS[palette][tone][theme], 1, role);
}

/** What of its color the rest of the map keeps while the legend singles something out, in percent. */
const FADED = 25;

/** The color of all that is not singled out: a neutral one, close to the background of the map. */
export function fadedColor(theme: Theme, role: Role, palette: MapPalette, background: string): string {
  return mixSrgb(categoryColor(theme, null, role, palette), background, FADED);
}

export function labelColors(fill: string): { main: string; sub: string } {
  const main = contrastRatio(fill, '#ffffff') >= 4.5 ? '#ffffff' : '#101113';
  const secondary = main === '#ffffff' ? '#ececee' : '#4a4e57';
  return { main, sub: contrastRatio(fill, secondary) >= 4.5 ? secondary : main };
}
