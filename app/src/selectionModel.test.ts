import { describe, expect, it } from 'vitest';
import { folderAbove, pickedIn, rangeTo } from './selectionModel';

describe('folderAbove', () => {
  it('finds the selected folder that an entry lies in, at any depth', () => {
    const folders = new Set(['/home/me/api', 'C:\\Users\\me']);
    expect(folderAbove('/home/me/api/target', folders)).toBe('/home/me/api');
    expect(folderAbove('/home/me/api/a/b/target', folders)).toBe('/home/me/api');
    expect(folderAbove('C:\\Users\\me\\AppData\\Local\\Temp', folders)).toBe('C:\\Users\\me');
  });

  it('does not take a similar name, the entry itself or something in it for one', () => {
    const folders = new Set(['/home/me/api']);
    expect(folderAbove('/home/me/api-2/target', folders)).toBeNull();
    expect(folderAbove('/home/me/api', folders)).toBeNull();
    expect(folderAbove('/home/me', folders)).toBeNull();
    // Here a backslash belongs to the name.
    expect(folderAbove('/home/me/api\\target', folders)).toBeNull();
  });
});

describe('pickedIn', () => {
  const items = [{ id: 1, path: '/a/one' }, { id: 2, path: '/a/two' }, { id: 3, path: '/b/three' }];
  const picked = (ids: number[], folders: string[], all = [1, 2, 3]) =>
    pickedIn(all, items.filter(({ id }) => all.includes(id)), new Set(ids), new Set(folders));

  it('counts what is selected and what goes with a selected folder, every item once', () => {
    expect(picked([], [])).toEqual({ total: 3, selected: 0, within: 0 });
    expect(picked([1, 9], [])).toEqual({ total: 3, selected: 1, within: 0 });
    expect(picked([3], ['/a'])).toEqual({ total: 3, selected: 3, within: 2 });
    expect(picked([1], ['/a'])).toEqual({ total: 3, selected: 2, within: 2 });
  });

  it('counts those as well of which only the number is known', () => {
    expect(pickedIn([1, 2, 3], items.slice(0, 1), new Set([2, 3]), new Set(['/a'])))
      .toEqual({ total: 3, selected: 3, within: 1 });
  });
});

describe('rangeTo', () => {
  const ids = [40, 10, 30, 20, 50];

  it('goes from the last ticked row to this one in the order on screen, both included', () => {
    expect(rangeTo(ids, 10, 20)).toEqual([10, 30, 20]);
    expect(rangeTo(ids, 20, 10)).toEqual([10, 30, 20]);
    expect(rangeTo(ids, 30, 30)).toEqual([30]);
    expect(rangeTo(ids, 40, 50)).toEqual(ids);
  });

  it('is this row alone when there is none before or it is not listed any more', () => {
    expect(rangeTo(ids, null, 30)).toEqual([30]);
    expect(rangeTo(ids, 99, 30)).toEqual([30]);
  });
});
