import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { strings } from '../strings';
import { MapNote } from './MapFrame';

const htmlOf = (note: Omit<Parameters<typeof MapNote>[0], 'onRetry'>) =>
  renderToStaticMarkup(<MapNote {...note} onRetry={() => {}} />);
const textOf = (note: Parameters<typeof htmlOf>[0]) => htmlOf(note).replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');

describe('MapNote', () => {
  it('says why there is nothing to see', () => {
    expect(textOf({ failed: null, empty: true, bytes: 0 })).toBe(`|${strings.mapNothing}|`);
    // A folder of a million small files is not empty.
    expect(textOf({ failed: null, empty: true, bytes: 5 })).toBe(`|${strings.mapAllSmall}|`);
    expect(textOf({ failed: null, empty: false, bytes: 5 })).toBe('');
  });

  it('says that the map could not be drawn, why, and offers another attempt', () => {
    const failed = { failed: 'unknown node', empty: false, bytes: 5 };
    expect(textOf(failed)).toBe(`|${strings.mapFailed}|unknown node|${strings.tryAgain}|`);
    expect(htmlOf(failed)).toContain('role="alert"');
  });

  it('names what is selected but too small to be drawn', () => {
    expect(textOf({ failed: null, empty: false, bytes: 5, sought: 'teaser-cut.mp4' }))
      .toBe(`|teaser-cut.mp4| ${strings.mapTooSmall}|`);
    // The folder is not empty then.
    expect(textOf({ failed: null, empty: true, bytes: 0, sought: 'a.txt' })).toBe(`|a.txt| ${strings.mapTooSmall}|`);
  });
});
