import { beforeEach, describe, expect, it } from 'vitest';
import { toggleHighlight, useMapHighlight } from './mapHighlight';

const highlighted = () => {
  const { category, age } = useMapHighlight.getState();
  return { category: [...category], age: [...age] };
};

describe('toggleHighlight', () => {
  beforeEach(() => useMapHighlight.setState(useMapHighlight.getInitialState(), true));

  it('singles out one entry after the other and lets go of them again', () => {
    toggleHighlight('category', 'video');
    toggleHighlight('category', 'archive');
    expect(highlighted().category).toEqual(['video', 'archive']);
    toggleHighlight('category', 'video');
    expect(highlighted().category).toEqual(['archive']);
    toggleHighlight('category', 'archive');
    expect(highlighted().category).toEqual([]);
  });

  it('keeps types and ages apart', () => {
    toggleHighlight('category', 'video');
    toggleHighlight('age', '4');
    expect(highlighted()).toEqual({ category: ['video'], age: ['4'] });
  });
});
