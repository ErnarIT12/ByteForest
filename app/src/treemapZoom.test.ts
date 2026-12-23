import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Rect } from './api';
import { buildLayout } from './treemapPaint';
import { over, treemapZoom, type Box } from './treemapZoom';

const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h });
const whole = box(0, 0, 200, 100);
const tile = box(20, 10, 40, 30);

/** Where `what` is while a transform goes from one to another and `p` of the way is done. */
const at = (what: Box, [from, to]: string[], p: number): Box => {
  const read = (transform: string) => transform.match(/-?[\d.]+(?:e-?\d+)?/g)!.map(Number);
  const [a, b] = [read(from), read(to)];
  const [x, y, sx, sy] = a.map((n, i) => n + (b[i] - n) * p);
  return box(x + what.x * sx, y + what.y * sy, what.w * sx, what.h * sy);
};
const expectBox = (a: Box, b: Box) => (['x', 'y', 'w', 'h'] as const).forEach((key) => expect(a[key]).toBeCloseTo(b[key], 6));

describe('over', () => {
  it('lays one box over another', () => {
    expectBox(at(tile, [over(tile, tile), over(tile, whole)], 1), whole);
    expectBox(at(whole, [over(whole, whole), over(whole, tile)], 1), tile);
  });
});

describe('treemapZoom', () => {
  // Folder 1 holds folder 2, whose tile it is. Two device pixels to a CSS pixel.
  const rect = (id: number, parent: number | null, { x, y, w, h }: Box): Rect =>
    ({ id, parent, name: `n${id}`, size: 1, is_dir: true, category: null, modified: 0, depth: parent ? 1 : 0, x: 2 * x, y: 2 * y, w: 2 * w, h: 2 * h });
  const outer = buildLayout([rect(1, null, whole), rect(2, 1, tile)], 2, 32, 400, 200);
  const inner = buildLayout([rect(2, 1, whole)], 2, 32, 400, 200);

  /** What the picture of the old map and the new map do, while this is moved by `matrix`. */
  const play = (inwards: boolean, matrix = [1, 1, 0, 0]) => {
    const [a, d, e, f] = matrix;
    vi.stubGlobal('getComputedStyle', () => ({ transform: '' }));
    vi.stubGlobal('DOMMatrixReadOnly', class { a = a; d = d; e = e; f = f; });
    const moves: { transform: string[] }[] = [];
    const element = { animate: (frames: { transform: string[] }) => moves.push(frames) } as unknown as HTMLCanvasElement;
    treemapZoom.play({
      before: inwards ? outer : inner, after: inwards ? inner : outer, folder: 2, inwards,
      drawing: element, picture: element, timing: { duration: 1, easing: 'linear' },
    });
    return { old: moves[0].transform, next: moves[1].transform };
  };
  afterEach(() => { vi.unstubAllGlobals(); });

  it('knows which folders it shows', () => {
    expect([treemapZoom.folder(outer), treemapZoom.shows(outer, 2), treemapZoom.shows(inner, 1)]).toEqual([1, true, false]);
  });

  it('opens a folder from its tile, with everything around it', () => {
    const { old, next } = play(true);
    for (const p of [0, 0.25, 0.5, 1]) expectBox(at(tile, old, p), at(whole, next, p));
    expectBox(at(whole, next, 0), tile);
    expectBox(at(whole, next, 1), whole);
  });

  it('puts a folder that is left back to its tile', () => {
    const { old, next } = play(false);
    for (const p of [0, 0.25, 0.5, 1]) expectBox(at(whole, old, p), at(tile, next, p));
    expectBox(at(tile, next, 0), whole);
    expectBox(at(whole, next, 1), whole);
  });

  it('goes on from where the map is half way of another change', () => {
    const seen = ({ x, y, w, h }: Box) => box(2 * x - 10, 3 * y + 5, 2 * w, 3 * h);
    for (const inwards of [true, false]) {
      const { old, next } = play(inwards, [2, 3, -10, 5]);
      // The picture shows the screen as it is.
      expectBox(at(whole, old, 0), whole);
      const [from, room] = inwards ? [seen(tile), whole] : [seen(whole), tile];
      for (const p of [0, 0.25, 0.5, 1]) expectBox(at(from, old, p), at(room, next, p));
      expectBox(at(room, next, 0), from);
      expectBox(at(whole, next, 1), whole);
    }
  });
});
