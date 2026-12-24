import { beforeEach, describe, expect, it } from 'vitest';
import { clearHighlight, toggleHighlight, useMapHighlight } from './mapHighlight';

const highlighted = () => {
  const { category, age, diff } = useMapHighlight.getState();
  return { category: [...category], age: [...age], diff: [...diff] };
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

  it('keeps types, ages, and diff tones apart', () => {
    toggleHighlight('category', 'video');
    toggleHighlight('age', '4');
    toggleHighlight('diff', 'shrunk');
    expect(highlighted()).toEqual({ category: ['video'], age: ['4'], diff: ['shrunk'] });
  });

  it('clears only the requested mode', () => {
    toggleHighlight('category', 'video');
    toggleHighlight('diff', 'added');
    toggleHighlight('diff', 'grown');
    clearHighlight('diff');
    expect(highlighted()).toEqual({ category: ['video'], age: [], diff: [] });
  });
});
