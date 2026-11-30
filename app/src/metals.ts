import type { FileCategory, MapPalette } from './api';
import { contrastRatio, mixSrgb } from './contrast';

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

// Each depth moves toward the same neutral endpoint, preserving the parent metal.
function tone(theme: Theme, metal: Metal, depth: number, role: Role, palette: MapPalette): string {
  const step = Math.min(6, Math.max(0, depth - 1)) * 3;
  const roleOffset = { file: 0, header: 12, dirFill: 22, dirStroke: 36 }[role];
  const swatch = PALETTE_TABLES[palette][metal][theme];
  return mixSrgb(theme === 'dark' ? '#000000' : '#ffffff', swatch, step + roleOffset);
}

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

export function labelColors(fill: string): { main: string; sub: string } {
  const main = contrastRatio(fill, '#ffffff') >= 4.5 ? '#ffffff' : '#101113';
  const secondary = main === '#ffffff' ? '#ececee' : '#4a4e57';
  return { main, sub: contrastRatio(fill, secondary) >= 4.5 ? secondary : main };
}
