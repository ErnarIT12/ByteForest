import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { strings } from '../strings';
import { MapFrame, MapNote } from './MapFrame';

const actions = vi.hoisted(() => ({ menu: null as object | null }));
vi.mock('../fileActions', () => ({ useFileActions: (select: (state: typeof actions) => unknown) => select(actions) }));

afterEach(() => vi.unstubAllGlobals());

describe('MapFrame', () => {
  it('tells about the item under the pointer as long as no menu is open', () => {
    vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 800 });
    const item = { id: 3, name: 'trip.mp4', size: 5, is_dir: false, category: null, modified: 0, diff: null };
    const map = () => renderToStaticMarkup(
      <MapFrame ref={{ current: null }} label="Map" kind="treemap" folderId={1} size={null} selected={null} viewSize={10}
        input={{ hover: { i: 0, x: 40, y: 40, middle: { x: 200, y: 200 }, folder: '/home/me' }, props: {} as never }}
        hovered={item} empty={false} failed={null} onRetry={() => {}}>{null}</MapFrame>,
    );
    expect(map()).toContain('role="tooltip"');
    actions.menu = {};
    expect(map()).not.toContain('role="tooltip"');
  });
});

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
