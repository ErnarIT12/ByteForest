import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { OTHER_ARC_ID } from '../api';
import { strings } from '../strings';
import { MapTooltip, type TooltipSubject } from './MapTooltip';

const noon = new Date(2024, 11, 29, 12).getTime() * 10_000 + 116_444_736_000_000_000;
const file: TooltipSubject = {
  id: 5, name: 'index.js', size: 250, is_dir: false, category: 'codebuild', modified: noon,
};
const hover = { i: 3, x: 100, y: 100, middle: { x: 300, y: 300 }, folder: '/home/me/web/node_modules' };
const textOf = (subject: TooltipSubject) =>
  renderToStaticMarkup(<MapTooltip subject={subject} hover={hover} viewSize={1000} />).replace(/<[^>]+>/g, '|');

describe('MapTooltip', () => {
  beforeAll(() => void vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 800 }));
  afterAll(() => void vi.unstubAllGlobals());

  it('tells at once what a file is, how large, where and how old', () => {
    const text = textOf(file);
    for (const part of ['index.js', '250 B', '25%', 'node_modules', strings.categoryNames.codebuild, 'Dec 29, 2024']) {
      expect(text).toContain(part);
    }
  });

  it('gives a folder neither a type nor an age', () => {
    const text = textOf({ ...file, name: 'react', is_dir: true, category: null });
    expect(text).toContain('react');
    expect(text).not.toContain(strings.tooltipLastChange(''));
    expect(text).not.toContain(strings.tooltipCategory(''));
  });

  it('calls the small rest of a folder by what it is', () => {
    const text = textOf({ id: OTHER_ARC_ID, name: '', size: 100, is_dir: false, category: null, modified: 0 });
    expect(text).toContain(strings.smallerItems);
    expect(text).toContain('10%');
    expect(text).not.toContain(strings.tooltipLastChange(''));
  });

  it('spells out what would turn a name around', () => {
    expect(textOf({ ...file, name: 'photo\u202Egnp.exe' })).toContain('photo[U+202E]gnp.exe');
  });

  it('tells what changed since the snapshot', () => {
    const grown = { status: 'grown' as const, base: 100, delta: 150, removed: null };
    expect(textOf({ ...file, diff: grown })).toContain('+150 B');
  });
});
