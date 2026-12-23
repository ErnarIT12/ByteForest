import { describe, expect, it } from 'vitest';
import { shownOptions } from './searchModel';

describe('shownOptions', () => {
  const all = ['video', 'archive', 'media'] as const;

  it('hides what there is nothing of, except when it is chosen', () => {
    const sizes = { video: 10, archive: 0, media: 5 };
    expect(shownOptions(all, '', sizes)).toEqual(['video', 'media']);
    expect(shownOptions(all, 'archive', sizes)).toEqual(['video', 'archive', 'media']);
  });

  it('waits for the sizes, but shows everything when they cannot be had', () => {
    expect(shownOptions(all, '', null)).toEqual([]);
    expect(shownOptions(all, 'media', null)).toEqual(['media']);
    expect(shownOptions(all, '', {})).toEqual([...all]);
  });
});
