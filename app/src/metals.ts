import type { FileCategory } from './api';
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
function tone(theme: Theme, metal: Metal, depth: number, role: Role): string {
  const step = Math.min(6, Math.max(0, depth - 1)) * 3;
  const roleOffset = { file: 0, header: 12, dirFill: 22, dirStroke: 36 }[role];
  return mixSrgb(theme === 'dark' ? '#000000' : '#ffffff', metals[metal][theme], step + roleOffset);
}

export function treemapColor(theme: Theme, slot: number, depth: number, role: Role): string {
  return tone(theme, FOLDER_METALS[Math.max(0, slot) % FOLDER_METALS.length], depth, role);
}

export function categoryColor(theme: Theme, category: FileCategory | null, role: Role): string {
  return tone(theme, CATEGORY_METALS[role === 'file' && category ? category : 'other'], 1, role);
}

export function labelColors(fill: string): { main: string; sub: string } {
  const main = contrastRatio(fill, '#ffffff') >= 4.5 ? '#ffffff' : '#101113';
  const secondary = main === '#ffffff' ? '#ececee' : '#4a4e57';
  return { main, sub: contrastRatio(fill, secondary) >= 4.5 ? secondary : main };
}
