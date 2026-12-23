import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SunburstArc } from './api';
import type { MapLook } from './mapColors';
import { buildSunburstLayout, openFan, placeIn, type SunburstLayout } from './sunburstPaint';
import { sunburstZoom } from './sunburstZoom';

const look: MapLook = { theme: 'dark', mode: 'depth', palette: 'metals', taken: 1, only: new Set() };
const arc = (id: number, parent: number, depth: number, start: number, end: number): SunburstArc =>
  ({ id, parent, name: `n${id}`, size: 1, depth, start, end, is_dir: true, category: null, modified: 0 });

// Folder 1 holds folder 10, and that holds folder 20 in its first half.
const outer = buildSunburstLayout([arc(10, 1, 1, 1, 3), arc(20, 10, 2, 1, 2)], { id: 1, name: 'a', size: 2 }, 1, 400, 400);
const inner = buildSunburstLayout([arc(20, 10, 1, 0, Math.PI)], { id: 10, name: 'b', size: 1 }, 1, 400, 400);
/** Radius and angles of the outer line of folder 20 where a drawing has it at rest. */
const atRest = (layout: SunburstLayout) => placeIn(openFan(layout), layout.arcs[layout.index.get(20)!]).slice(1);

/** The animations in the order of their start; `progress` is null once one is over. */
let motions: { progress: number | null }[];
/** Lines of arcs in the order in which they were drawn. */
let lines: number[][];
let nextFrame: (() => void) | null;
let canvasAt: string;

const animate = () => {
  const timing = { progress: 0 };
  motions.push(timing);
  return { effect: { getComputedTiming: () => timing } };
};

beforeEach(() => {
  motions = [];
  nextFrame = null;
  vi.stubGlobal('Path2D', class {
    moveTo() {}
    lineTo() {}
    arc(_x: number, _y: number, ...line: number[]) { lines.push(line.slice(0, 3)); }
  });
  const ctx = new Proxy({}, { get: () => () => {}, set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ style: {}, getContext: () => ctx, animate }) });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => ' #123456' }));
  vi.stubGlobal('requestAnimationFrame', (draw: () => void) => { nextFrame = draw; });
});
afterEach(() => { vi.unstubAllGlobals(); });

/** Goes from one drawing to the other and returns where folder 20 is drawn first. */
const go = (zoom: ReturnType<typeof sunburstZoom>, before: SunburstLayout, after: SunburstLayout) => {
  const drawing = { animate, before: () => { canvasAt = 'below'; }, after: () => { canvasAt = 'above'; } };
  lines = [];
  zoom.play({
    before, after, folder: 10, inwards: after === inner,
    drawing: drawing as unknown as HTMLElement,
    picture: { animate } as unknown as HTMLCanvasElement,
    timing: { duration: 1, easing: 'linear' },
  });
  return lines[0];
};
/** Where folder 20 is drawn when the animation that was started as the `i`th is `progress` of the way. */
const later = (i: number, progress: number) => {
  motions[i].progress = progress;
  lines = [];
  nextFrame?.();
  return lines[0];
};
const expectLine = (a: number[], b: number[]) => {
  expect(a).toHaveLength(3);
  a.forEach((n, i) => expect(n).toBeCloseTo(b[i], 6));
};

describe('sunburstZoom', () => {
  it('knows which folders it shows', () => {
    const zoom = sunburstZoom(look);
    expect([zoom.folder(outer), zoom.shows(outer, 20), zoom.shows(inner, 1)]).toEqual([1, true, false]);
  });

  it('opens a folder out of its arc, below its own drawing', () => {
    expectLine(go(sunburstZoom(look), outer, inner), atRest(outer));
    expectLine(later(0, 1), atRest(inner));
    expect(canvasAt).toBe('below');
  });

  it('folds a folder that is left up to its arc, above what it is part of', () => {
    expectLine(go(sunburstZoom(look), inner, outer), atRest(inner));
    expectLine(later(0, 1), atRest(outer));
    expect(canvasAt).toBe('above');
  });

  it('goes on from where a folder is half way of another change', () => {
    const zoom = sunburstZoom(look);
    go(zoom, outer, inner);
    const half = later(0, 0.4);
    expect(half).not.toEqual(atRest(inner));
    expectLine(go(zoom, inner, outer), half);
  });

  it('draws nothing more when it is over, and starts anew from the open circle', () => {
    const zoom = sunburstZoom(look);
    go(zoom, outer, inner);
    motions[0].progress = null;
    const last = nextFrame!;
    nextFrame = null;
    lines = [];
    last();
    expect([lines, nextFrame]).toEqual([[], null]);
    expectLine(go(zoom, inner, outer), atRest(inner));
  });
});
