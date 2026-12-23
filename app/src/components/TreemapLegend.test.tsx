import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AGE_LIMITS } from '../age';
import type { MapLook } from '../mapColors';
import { CATEGORIES, ageColor, categoryColor } from '../metals';
import { strings } from '../strings';
import { ColorLegend } from './TreemapLegend';

const legend = (mode: MapLook['mode']) =>
  renderToStaticMarkup(<ColorLegend look={{ theme: 'light', palette: 'metals', taken: 0, mode }} />);
const entries = (html: string) => (html.match(/<li>.*?<\/li>/g) ?? []).map((li) => [
  /background:(#\w+)/.exec(li)?.[1], li.replace(/<[^>]*>/g, ''),
]);

describe('ColorLegend', () => {
  it('names every type in the color it has on the map', () => {
    expect(entries(legend('category'))).toEqual(
      CATEGORIES.map((category) => [categoryColor('light', category, 'file'), strings.categoryNames[category]]),
    );
  });

  it('names every age from the youngest to the oldest, and what has none', () => {
    const steps = AGE_LIMITS.length + 1;
    expect(strings.ageSteps).toHaveLength(steps);
    expect(strings.ageLimits).toHaveLength(AGE_LIMITS.length);
    expect(entries(legend('age'))).toEqual([
      ...strings.ageSteps.map((name, step) => [ageColor('light', step, 'file'), name]),
      [ageColor('light', null, 'file'), strings.ageUnknown],
    ]);
    expect(legend('age')).toContain(strings.legendAge);
  });

  it('is left out when the colors only tell folders apart', () => {
    expect(legend('depth')).toBe('');
  });
});
