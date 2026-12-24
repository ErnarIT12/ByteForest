import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FilterChips } from './FilterChips';

type Fruit = 'apple' | 'pear' | 'plum';

const buttons = (chosen: Fruit | '', sizes: Partial<Record<Fruit, number>> | null) => renderToStaticMarkup(
  <FilterChips<Fruit> label="Fruit" all="All fruit" options={['apple', 'pear', 'plum']} name={(id) => id}
    chosen={chosen} sizes={sizes} onChoose={() => {}} />,
).match(/<button.*?<\/button>/g)!;
const chips = (...choice: Parameters<typeof buttons>) => buttons(...choice).map((chip) => [
  chip.replace(/<[^>]*>/g, '').trim(), chip.includes('aria-pressed="true"'),
]);

describe('FilterChips', () => {
  it('offers what there is, with its size, and marks what is chosen', () => {
    expect(chips('', { apple: 1024, pear: 0 })).toEqual([['All fruit', true], ['apple 1.0 KB', false], ['plum', false]]);
    expect(chips('apple', { apple: 1024, pear: 0, plum: 0 })).toEqual([['All fruit', false], ['apple 1.0 KB', true]]);
  });

  it('keeps the chosen one even if there is nothing of it, or nothing is known yet', () => {
    expect(chips('pear', { apple: 0, pear: 0, plum: 0 })).toEqual([['All fruit', false], ['pear 0 B', true]]);
    expect(chips('pear', null)).toEqual([['All fruit', false], ['pear', true]]);
  });

  it('sets off a choice that leaves something out, but not that of everything', () => {
    const setOff = (chosen: Fruit | '') => buttons(chosen, null).filter((chip) => chip.includes('data-set'));
    expect(setOff('')).toEqual([]);
    expect(setOff('pear')).toHaveLength(1);
    expect(setOff('pear')[0]).toContain('pear');
  });
});
