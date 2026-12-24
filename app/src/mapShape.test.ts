import { describe, expect, it } from 'vitest';
import { OTHER_ARC_ID, type Rect, type SunburstArc } from './api';
import { MIDDLE, NOTHING, sunburstShape, treemapShape } from './mapShape';
import { buildSunburstLayout } from './sunburstPaint';
import { buildLayout } from './treemapPaint';

const file = { category: null, modified: 0, is_dir: false, size: 1 };
const folder = { ...file, is_dir: true };
const focus = [{ id: 1, name: 'C:' }, { id: 10, name: 'home' }];

describe('treemapShape', () => {
  // Folder 10 with folder 11 on the left, that holds file 13, and file 12 on the right.
  const rects: Rect[] = [
    { ...folder, id: 10, parent: 1, name: 'home', depth: 0, x: 0, y: 0, w: 200, h: 200, size: 9 },
    { ...folder, id: 11, parent: 10, name: 'a', depth: 1, x: 2, y: 2, w: 120, h: 196, size: 6 },
    { ...file, id: 12, parent: 10, name: 'b', depth: 1, x: 122, y: 2, w: 76, h: 196, size: 3 },
    { ...file, id: 13, parent: 11, name: 'c', depth: 2, x: 4, y: 40, w: 116, h: 156, size: 6 },
  ];
  // Two device pixels to a CSS pixel.
  const shape = treemapShape(buildLayout(rects, 2, 32, 200, 200));

  it('finds what lies under a point, but not the open folder itself', () => {
    expect(shape.at(20, 60)).toBe(3);
    expect(shape.at(20, 5)).toBe(1);
    expect(shape.at(0.5, 0.5)).toBe(NOTHING);
    expect(shape.at(500, 500)).toBe(NOTHING);
    expect(shape.rootId).toBe(10);
    expect(shape.item(0)).toBeNull();
    expect(shape.item(3)?.id).toBe(13);
  });

  it('knows the way to an item and its middle', () => {
    expect(shape.way(3, focus).map(({ id }) => id)).toEqual([1, 10, 11, 13]);
    expect(shape.middle(2)).toEqual({ x: 80, y: 50 });
  });

  it('goes from nothing to the largest item and on by direction', () => {
    expect(shape.next(NOTHING, 'ArrowLeft')).toBe(1);
    expect(shape.next(1, 'ArrowRight')).toBe(2);
    expect(shape.next(2, 'ArrowRight')).toBe(NOTHING);
  });

  it('goes on beside the folder where nothing is left in it', () => {
    expect(shape.next(3, 'ArrowRight')).toBe(2);
    expect(shape.next(3, 'ArrowLeft')).toBe(NOTHING);
  });
});

describe('sunburstShape', () => {
  // Folder 10 with folder 11 on the right half, that holds file 13, file 12 and the small rest.
  const arcs: SunburstArc[] = [
    { ...folder, id: 11, parent: 10, name: 'a', depth: 1, start: 0, end: Math.PI, size: 6 },
    { ...file, id: 12, parent: 10, name: 'b', depth: 1, start: Math.PI, end: 1.5 * Math.PI, size: 3 },
    { ...file, id: OTHER_ARC_ID, parent: 10, name: '', depth: 1, start: 1.5 * Math.PI, end: 2 * Math.PI },
    { ...file, id: 13, parent: 11, name: 'c', depth: 2, start: 0, end: Math.PI, size: 6 },
  ];
  const layout = buildSunburstLayout(arcs, { id: 10, name: 'home', size: 9 }, 2, 400, 400);
  const shape = sunburstShape(layout);

  it('tells the middle, an arc and nothing apart', () => {
    expect(shape.at(100, 100)).toBe(MIDDLE);
    const { x, y } = shape.middle(3);
    expect(shape.at(x, y)).toBe(3);
    expect(shape.at(1, 1)).toBe(NOTHING);
  });

  it('has no item for the small rest', () => {
    expect(shape.item(2)).toBeNull();
    expect(shape.item(NOTHING)).toBeNull();
    expect(shape.item(3)?.id).toBe(13);
    expect(shape.way(3, focus).map(({ id }) => id)).toEqual([1, 10, 11, 13]);
  });

  it('goes around the ring with left and right, and between the rings with up and down', () => {
    expect(shape.next(NOTHING, 'ArrowRight')).toBe(0);
    expect(shape.next(0, 'ArrowRight')).toBe(1);
    expect(shape.next(1, 'ArrowLeft')).toBe(0);
    expect(shape.next(0, 'ArrowDown')).toBe(3);
    expect(shape.next(3, 'ArrowUp')).toBe(0);
    expect(shape.next(0, 'ArrowUp')).toBe(NOTHING);
  });
});
