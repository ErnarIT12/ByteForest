import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { ScanProgress } from '../api';
import { ScanProgressLine } from './ScanProgressText';

const walking: ScanProgress = {
  scan_id: 1, files: 1200, dirs: 90, bytes: 5000, phase: 'Walking', share: 0.4399,
};

function textOf(progress: ScanProgress | null): string {
  const html = renderToStaticMarkup(<ScanProgressLine progress={progress} elapsed={3400} />);
  return html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');
}

it('says how much of the scan is done, never more than that', () => {
  expect(textOf(walking)).toBe('|Reading folders |43%|1.2K files|· 3.4 s|');
  expect(textOf({ ...walking, share: 0.996 })).toContain('|99%|');
  expect(textOf({ ...walking, share: 0 })).toContain('|0%|');
});

it('shows no percent when nothing tells', () => {
  expect(textOf({ ...walking, share: null })).toBe('|Reading folders|1.2K files|· 3.4 s|');
  expect(textOf(null)).toBe('|Starting|3.4 s|');
});

it('shows no percent for what follows the reading', () => {
  expect(textOf({ ...walking, phase: 'Building', share: 1 })).toBe('|Adding up sizes|1.2K files|· 3.4 s|');
  expect(textOf({ ...walking, phase: 'Parsing', files: 0, share: 1 })).toBe('|Sorting the files|3.4 s|');
});

it('counts no files before any of them is known', () => {
  expect(textOf({ ...walking, phase: 'Reading', files: 0, dirs: 0 })).toBe('|Reading the file table |43%|3.4 s|');
});
