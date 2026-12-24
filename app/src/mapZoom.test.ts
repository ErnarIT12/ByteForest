import { describe, expect, it } from 'vitest';
import { zoomBetween, type Place } from './mapZoom';

/** A map of the last folder of `path` that shows this and the folders `drawn`. */
const place = (path: number[], ...drawn: number[]): Place =>
  ({ path, shows: (id) => id === path.at(-1) || drawn.includes(id) });

describe('zoomBetween', () => {
  it('goes into the folder that is opened and comes back out of it', () => {
    const outer = place([1, 2], 3);
    const inner = place([1, 2, 3]);
    expect(zoomBetween(outer, inner)).toEqual({ inwards: true, folder: 3 });
    expect(zoomBetween(inner, outer)).toEqual({ inwards: false, folder: 3 });
  });

  it('takes the closest folder on the way that is drawn', () => {
    const outer = place([1], 2, 3);
    expect(zoomBetween(outer, place([1, 2, 3, 4, 5]))).toEqual({ inwards: true, folder: 3 });
    expect(zoomBetween(place([1, 2, 3, 4, 5]), outer)).toEqual({ inwards: false, folder: 3 });
  });

  it('is not there where no folder contains the other or nothing of it is drawn', () => {
    expect(zoomBetween(place([1, 2], 5), place([1, 3], 4))).toBeNull();
    expect(zoomBetween(place([1, 2], 5), place([1, 3, 4]))).toBeNull();
    expect(zoomBetween(place([1, 2], 5), place([1, 2], 5))).toBeNull();
    expect(zoomBetween(place([1]), place([1, 2]))).toBeNull();
  });
});
