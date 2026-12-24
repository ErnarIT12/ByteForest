import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AGE_LIMITS } from '../age';
import type { MapLook } from '../mapColors';
import { CATEGORIES, ageColor, categoryColor, diffColor } from '../metals';
import { strings } from '../strings';
import { ColorLegend } from './TreemapLegend';

const legend = (mode: MapLook['mode'], only: string[] = [], sizes: Record<string, number> = {}) =>
  renderToStaticMarkup(
    <ColorLegend look={{ theme: 'light', palette: 'metals', taken: 0, mode, only: new Set(only) }} sizes={sizes}
      onToggle={() => {}} />,
  );
const entries = (html: string) => (html.match(/<li>.*?<\/li>/g) ?? []).map((li) => [
  /background:(#\w+)/.exec(li)?.[1], li.replace(/<[^>]*>/g, ''),
]);
const pressed = (html: string) =>
  (html.match(/<button.*?<\/button>/g) ?? []).filter((b) => b.includes('aria-pressed="true"')).map((b) => b.replace(/<[^>]*>/g, ''));

describe('ColorLegend', () => {
  it('names every type in the color it has on the map', () => {
    expect(entries(legend('category'))).toEqual(
      CATEGORIES.map((category) => [categoryColor('light', category, 'file'), strings.categoryNames[category]]),
    );
  });

  it('names every age from the youngest to the oldest', () => {
    const steps = AGE_LIMITS.length + 1;
    expect(strings.ageSteps).toHaveLength(steps);
    expect(strings.ageLimits).toHaveLength(AGE_LIMITS.length);
    expect(entries(legend('age'))).toEqual(
      strings.ageSteps.map((name, step) => [ageColor('light', step, 'file'), name]),
    );
    expect(legend('age')).toContain(strings.legendAge);
  });

  it('names files without a date where there are any, and while they are singled out', () => {
    const last = (html: string) => entries(html).at(-1);
    const entry = [ageColor('light', null, 'file'), strings.ageUnknown];
    expect(last(legend('age', [], { unknown: 1024 }))).toEqual([entry[0], `${entry[1]}1.0 KB`]);
    expect(last(legend('age', ['unknown']))).toEqual(entry);
    expect(entries(legend('age', [], { unknown: 0 }))).toHaveLength(strings.ageSteps.length);
  });

  it('names every diff tone in Changes mode and marks active switches', () => {
    const html = legend('diff', ['added']);
    expect(html).toContain(`aria-label="${strings.diffLegendLabel}"`);
    expect(entries(html)).toEqual([
      [diffColor('light', 'grown', 'file'), strings.diffLegendGrown],
      [diffColor('light', 'added', 'file'), strings.diffLegendNew],
      [diffColor('light', 'shrunk', 'file'), strings.diffLegendShrunk],
    ]);
    expect(pressed(html)).toEqual([strings.diffLegendNew]);
  });

  it('is left out when the colors only tell folders apart', () => {
    expect(legend('depth')).toBe('');
  });

  it('is a row of switches that tell which entries are singled out', () => {
    expect(pressed(legend('category'))).toEqual([]);
    expect(pressed(legend('category', ['video', 'other']))).toEqual(['Video', 'Other']);
    expect(pressed(legend('age', ['4', 'unknown']))).toEqual(['over 5 years', 'unknown']);
    expect(legend('category').match(/<button/g)).toHaveLength(CATEGORIES.length);
  });

  it('tells how much there is of what is known, also of what there is nothing', () => {
    const html = legend('category', [], { video: 480 * 1024 ** 2, archive: 0 });
    expect(entries(html).slice(0, 3).map(([, text]) => text)).toEqual(['Video480.0 MB', 'Archives0 B', 'Disk images']);
    expect(html).toContain(`title="${strings.legendHighlight('480.0 MB')}"`);
    expect(html).toContain(`title="${strings.legendHighlight(null)}"`);
  });
});
