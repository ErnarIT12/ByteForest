import { describe, expect, it, vi } from 'vitest';
import { OTHER_ARC_ID, type SunburstArc } from './api';
import {
  arcColors as colorsOn,
  arcRadii,
  buildSunburstLayout,
  foldedInto,
  halfWay,
  isNodeArc,
  labelRoom,
  normalizeAngle,
  openFan,
  paintFan,
  paintSunburst,
  placeIn,
  paintSunburstHighlights,
  sunburstCrumbsTo,
  sunburstGeometry,
  sunburstHitTest,
} from './sunburstPaint';
import { mixSrgb } from './contrast';
import { slotPicker, type MapLook } from './mapColors';
import { ageColor, categoryColor, treemapColor } from './metals';

const TAU = Math.PI * 2;

const arc = (
  id: number,
  parent: number,
  depth: number,
  start: number,
  end: number,
  isDir = true,
  extra: Partial<SunburstArc> = {},
): SunburstArc => ({
  id,
  parent,
  name: `n${id}`,
  size: Math.round((end - start) * 1000),
  depth,
  start,
  end,
  is_dir: isDir,
  category: isDir ? null : 'video',
  modified: 0,
  ...extra,
});
const look = (theme: MapLook['theme'], mode: MapLook['mode'], ...only: string[]): MapLook =>
  ({ theme, mode, palette: 'metals', taken: 1, only: new Set(only) });
const arcColors = (of: MapLook) => colorsOn(of, '#0d0e10');

// Focus 1. Ring 1: dir 10 (0..π), file 11 (π..1.5π), other (1.5π..2π).
// Ring 2: files 20 and 21 inside dir 10.
const arcs: SunburstArc[] = [
  arc(10, 1, 1, 0, Math.PI),
  arc(11, 1, 1, Math.PI, 1.5 * Math.PI, false),
  arc(OTHER_ARC_ID, 1, 1, 1.5 * Math.PI, TAU, false, { name: '', category: null }),
  arc(20, 10, 2, 0, Math.PI / 4, false),
  arc(21, 10, 2, Math.PI / 4, Math.PI / 2, false),
];
const root = { id: 1, name: 'root', size: 4000 };

// 400x400 canvas, dpr 1: centre (200, 200).
const layout = () => buildSunburstLayout(arcs, root, 1, 400, 400);

describe('sunburst geometry', () => {
  it('fits the rings into the canvas with a centre disc', () => {
    const g = sunburstGeometry(400, 400, 4, 1);
    expect(g.cx).toBe(200);
    expect(g.cy).toBe(200);
    expect(g.hole).toBeGreaterThanOrEqual(34);
    expect(g.hole + 4 * g.ring).toBeLessThanOrEqual(200);
    expect(g.ring).toBeGreaterThan(0);
  });

  it('caps the ring thickness and survives degenerate canvases', () => {
    expect(sunburstGeometry(2000, 2000, 1, 1).ring).toBeLessThanOrEqual(96);
    const tiny = sunburstGeometry(4, 4, 3, 1);
    expect(Number.isFinite(tiny.ring) && tiny.ring >= 0).toBe(true);
    expect(sunburstGeometry(0, 0, 0, 1).ring).toBe(0);
  });

  it('scales with the device pixel ratio', () => {
    const a = sunburstGeometry(400, 400, 3, 1);
    const b = sunburstGeometry(800, 800, 3, 2);
    expect(b.hole).toBeCloseTo(2 * a.hole, 5);
    expect(b.ring).toBeCloseTo(2 * a.ring, 5);
  });
});

describe('sunburst layout', () => {
  it('derives rings, parents, ring ranges and palette slots', () => {
    const l = layout();
    expect(l.rings).toBe(2);
    expect(l.ringStart).toEqual([0, 3, 5]);
    expect(Array.from(l.parentIndex)).toEqual([-1, -1, -1, 0, 0]);
    const [folder, loose, merged, ...inside] = l.slot;
    expect(inside).toEqual([folder, folder]);
    expect(loose).toBe(slotPicker()({ name: 'n11', is_dir: false }));
    expect(loose).not.toBe(folder);
    expect(merged).toBe(loose);
    expect(l.index.get(21)).toBe(4);
    expect(l.index.has(OTHER_ARC_ID)).toBe(false);
    expect(isNodeArc(l, 2)).toBe(false);
    expect(isNodeArc(l, 3)).toBe(true);
  });

  it('repairs arcs delivered out of order and handles an empty result', () => {
    const l = buildSunburstLayout([...arcs].reverse(), root, 1, 400, 400);
    expect(l.arcs.map((a) => a.id)).toEqual([10, 11, OTHER_ARC_ID, 20, 21]);
    const none = buildSunburstLayout([], root, 1, 400, 400);
    expect(none.rings).toBe(0);
    expect(sunburstHitTest(none, 200, 100)).toEqual({ zone: 'none' });
  });

  it('builds the breadcrumb path from the arc up to the focus', () => {
    const l = layout();
    const focus = [{ id: 1, name: 'root' }];
    expect(sunburstCrumbsTo(l, 4, focus).map((c) => c.id)).toEqual([1, 10, 21]);
    expect(sunburstCrumbsTo(l, 1, focus).map((c) => c.id)).toEqual([1, 11]);
  });
});

describe('normalizeAngle', () => {
  it('wraps any angle into [0, TAU)', () => {
    expect(normalizeAngle(-Math.PI / 2)).toBeCloseTo(1.5 * Math.PI, 9);
    expect(normalizeAngle(TAU)).toBeCloseTo(0, 9);
    expect(normalizeAngle(2.5 * TAU)).toBeCloseTo(Math.PI, 9);
    expect(normalizeAngle(Number.NaN)).toBe(0);
    expect(normalizeAngle(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('sunburst hit test', () => {
  const l = layout();
  const { cx, cy, hole, ring } = l;
  /** Point at clockwise angle `a` from 12 o'clock and radius `r`. */
  const at = (a: number, r: number): [number, number] => [cx + r * Math.sin(a), cy - r * Math.cos(a)];

  it('finds the centre disc', () => {
    expect(sunburstHitTest(l, cx, cy)).toEqual({ zone: 'center' });
    expect(sunburstHitTest(l, ...at(1, hole - 1))).toEqual({ zone: 'center' });
  });

  it('maps the radius to a ring and the angle to an arc, clockwise from 12 o clock', () => {
    expect(sunburstHitTest(l, ...at(0.5, hole + ring / 2))).toEqual({ zone: 'arc', index: 0 });
    // Three o'clock is a quarter turn: still inside the first directory.
    expect(sunburstHitTest(l, ...at(Math.PI / 2, hole + ring / 2))).toEqual({ zone: 'arc', index: 0 });
    // Six o'clock to nine o'clock belongs to the file.
    expect(sunburstHitTest(l, ...at(1.25 * Math.PI, hole + ring / 2))).toEqual({ zone: 'arc', index: 1 });
    expect(sunburstHitTest(l, ...at(1.75 * Math.PI, hole + ring / 2))).toEqual({ zone: 'arc', index: 2 });
    expect(sunburstHitTest(l, ...at(0.1, hole + 1.5 * ring))).toEqual({ zone: 'arc', index: 3 });
    expect(sunburstHitTest(l, ...at(1.0, hole + 1.5 * ring))).toEqual({ zone: 'arc', index: 4 });
  });

  it('reports nothing in gaps, outside the rings and for non-finite points', () => {
    // Second ring only covers the first quarter turn.
    expect(sunburstHitTest(l, ...at(Math.PI, hole + 1.5 * ring))).toEqual({ zone: 'none' });
    expect(sunburstHitTest(l, ...at(0.2, hole + 2.5 * ring))).toEqual({ zone: 'none' });
    expect(sunburstHitTest(l, Number.NaN, 3)).toEqual({ zone: 'none' });
  });

  it('treats the seam at 12 o clock consistently', () => {
    expect(sunburstHitTest(l, cx, cy - hole - 2)).toEqual({ zone: 'arc', index: 0 });
    expect(sunburstHitTest(l, cx - 0.01, cy - hole - 2)).toEqual({ zone: 'arc', index: 2 });
  });

  it('gives each arc its ring radii', () => {
    expect(arcRadii(l, 3)).toEqual({ r0: hole + ring, r1: hole + 2 * ring });
  });
});

describe('a folder that folds and unfolds', () => {
  // Folder 1 holds folder 10, that one folder 20, and that one file 30.
  const outer = buildSunburstLayout([
    arc(10, 1, 1, 1, 4), arc(20, 10, 2, 1.5, 3), arc(30, 20, 3, 1.5, 2.5, false),
  ], root, 1, 400, 400);
  const turn = (a: number, start: number, end: number) => ((a - start) / (end - start)) * TAU;
  const middle = buildSunburstLayout([
    arc(20, 10, 1, turn(1.5, 1, 4), turn(3, 1, 4)), arc(30, 20, 2, turn(1.5, 1, 4), turn(2.5, 1, 4), false),
  ], { ...root, id: 10 }, 1, 400, 400);
  const inner = buildSunburstLayout([arc(30, 20, 1, 0, turn(2.5, 1.5, 3), false)], { ...root, id: 20 }, 1, 400, 400);
  const close = (a: number[], b: number[]) => {
    expect(a).toHaveLength(b.length);
    a.forEach((n, i) => expect(n).toBeCloseTo(b[i], 6));
  };

  it('has everything in it where the wider drawing has it', () => {
    const fan = foldedInto(outer, 10, openFan(outer));
    close(placeIn(fan, middle.arcs[0]), placeIn(openFan(outer), outer.arcs[1]));
    close(placeIn(fan, middle.arcs[1]), placeIn(openFan(outer), outer.arcs[2]));
    // Itself, too, that is in the middle of its own drawing.
    const { r0, r1 } = arcRadii(outer, 0);
    expect([fan.start, fan.end, fan.inner, fan.hole]).toEqual([1, 4, r0, r1]);
  });

  it('can lie in one that is folded itself', () => {
    close(Object.values(foldedInto(middle, 20, foldedInto(outer, 10, openFan(outer)))), Object.values(foldedInto(outer, 20, openFan(outer))));
    close(placeIn(foldedInto(middle, 20, openFan(middle)), inner.arcs[0]), placeIn(openFan(middle), middle.arcs[1]));
  });

  it('is drawn as always when it is open', () => {
    const { r0, r1 } = arcRadii(outer, 2);
    expect(placeIn(openFan(outer), outer.arcs[2])).toEqual([r0, r1, 1.5 - Math.PI / 2, 2.5 - Math.PI / 2]);
  });

  it('goes straight from one to the other', () => {
    const fan = foldedInto(outer, 10, openFan(outer));
    const open = openFan(middle);
    expect(halfWay(fan, open, 0)).toEqual(fan);
    expect(halfWay(fan, open, 1)).toEqual(open);
    expect(halfWay(fan, open, 0.25).start).toBeCloseTo(0.75);
    expect(halfWay(fan, open, 0.25).inner).toBeCloseTo(0.75 * fan.inner);
  });
});

describe('arcColors', () => {
  const dir = arcs[0];
  const file = arcs[3];

  it('gives folders the shade of a name strip and files that of a tile', () => {
    expect(arcColors(look('dark', 'depth'))(file, 3)).toBe(treemapColor('dark', 3, 2, 'file'));
    expect(arcColors(look('light', 'depth'))(dir, 1)).toBe(treemapColor('light', 1, 1, 'header'));
    expect(arcColors(look('light', 'category'))(file, 3)).toBe(categoryColor('light', 'video', 'file'));
    expect(arcColors(look('light', 'category'))(dir, 3)).toBe(categoryColor('light', null, 'header'));
    expect(arcColors(look('light', 'age'))(dir, 3)).toBe(ageColor('light', null, 'header'));
  });

  it('draws the merged arc neutral in every mode', () => {
    const other = arcs[2];
    expect(arcColors(look('dark', 'depth'))(other, 2)).toBe(categoryColor('dark', null, 'file'));
    expect(arcColors(look('dark', 'category'))(other, 2)).toBe(categoryColor('dark', null, 'file'));
    expect(arcColors(look('dark', 'age'))(other, 2)).toBe(ageColor('dark', null, 'file'));
  });
});

describe('arcs beside what the legend singles out', () => {
  it('fade, and the merged arc always does', () => {
    const [dir, , other, file] = arcs;
    const color = arcColors(look('dark', 'category', 'other', 'video'));
    expect(color(file, 3)).toBe(categoryColor('dark', 'video', 'file'));
    // It may well hold some of them, but nobody can tell.
    expect(color(other, 3)).toBe(mixSrgb(categoryColor('dark', null, 'file'), '#0d0e10', 25));
    expect(color(dir, 3)).toBe(mixSrgb(categoryColor('dark', null, 'header'), '#0d0e10', 25));
  });
});

describe('labelRoom', () => {
  it('prefers the direction with more room', () => {
    const wideArc = labelRoom(300, 40, 100, 13, 30);
    expect(wideArc?.mode).toBe('tangent');
    const thinArc = labelRoom(18, 90, 100, 13, 30);
    expect(thinArc?.mode).toBe('radial');
    expect(thinArc?.room).toBeGreaterThan(70);
  });

  it('refuses arcs that cannot hold a readable label', () => {
    expect(labelRoom(8, 90, 100, 13, 30)).toBeNull();
    expect(labelRoom(300, 10, 100, 13, 30)).toBeNull();
    expect(labelRoom(20, 20, 100, 13, 30)).toBeNull();
  });

  it('limits tangent text so the straight chord stays inside a curved ring', () => {
    const near = labelRoom(2000, 30, 40, 13, 10);
    expect(near?.room).toBeLessThan(2000 * 0.9);
    expect(near?.room).toBeCloseTo(Math.sqrt(0.3 * 30 * 8 * 40), 5);
  });
});

/** A canvas context that records calls and measures text as 6 px per character. */
function stubContext() {
  const calls: string[] = [];
  const texts: string[] = [];
  const ctx = new Proxy(
    {},
    {
      get: (_t, prop: string) => {
        if (prop === 'measureText') return (t: string) => ({ width: t.length * 6 });
        return (...args: unknown[]) => {
          calls.push(`${prop}(${args.length})`);
          if (prop === 'fillText') texts.push(String(args[0]));
        };
      },
      set: () => true,
    },
  ) as unknown as CanvasRenderingContext2D;
  return { ctx, calls, texts };
}

class FakePath2D {
  static closed = 0;
  ops = 0;
  moveTo() { this.ops += 1; }
  lineTo() { this.ops += 1; }
  arc() { this.ops += 1; }
  closePath() { FakePath2D.closed += 1; }
}

describe('paintSunburst', () => {
  const colors = { background: '#222222', centerFill: '#333333', ink: '#ffffff', inkSub: '#cccccc' };

  it('batches arcs of the same colour into one fill and one stroke', () => {
    vi.stubGlobal('Path2D', FakePath2D);
    try {
      const many: SunburstArc[] = [];
      for (let i = 0; i < 2000; i += 1) {
        many.push(arc(100 + i, 1, 1, (i * TAU) / 2000, ((i + 1) * TAU) / 2000, false));
      }
      const l = buildSunburstLayout(many, root, 1, 800, 800);
      const { ctx, calls } = stubContext();
      const dark = look('dark', 'category');
      FakePath2D.closed = 0;
      paintSunburst(ctx, l, dark, colors, null);
      // Chromium measures the whole path every time: half a second for 8000 arcs.
      expect(FakePath2D.closed).toBe(0);
      // All files are "video": a single colour group.
      expect(calls.filter((c) => c.startsWith('fill(1)')).length).toBe(1);
      expect(calls.filter((c) => c.startsWith('stroke(1)')).length).toBe(1);
      // A second paint with the same look reuses the cached paths.
      const again = stubContext();
      paintSunburst(again.ctx, l, dark, colors, null);
      expect(again.calls.length).toBeLessThanOrEqual(calls.length);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('leaves what is around a folded folder clear, and names nothing', () => {
    vi.stubGlobal('Path2D', FakePath2D);
    try {
      const l = layout();
      const { ctx, calls, texts } = stubContext();
      paintFan(ctx, l, foldedInto(l, 10, openFan(l)), look('dark', 'depth'), colors);
      expect(calls[0]).toBe('setTransform(6)');
      expect(calls).toContain('clearRect(4)');
      expect(calls).not.toContain('fillRect(4)');
      expect(texts).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('names only the files that the legend singles out, and every folder', () => {
    vi.stubGlobal('Path2D', FakePath2D);
    try {
      const l = layout();
      const named = (...only: string[]) => {
        const { ctx, texts } = stubContext();
        paintSunburst(ctx, l, look('dark', 'category', ...only), colors, null, 1, 'root');
        return texts;
      };
      expect(named()).toEqual(['n10', 'n11', '…', 'n20', 'n21', 'root', '3.9 KB']);
      expect(named('video')).toEqual(['n10', 'n11', 'n20', 'n21', 'root', '3.9 KB']);
      expect(named('archive')).toEqual(['n10', 'root', '3.9 KB']);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('paints and marks changes without throwing', () => {
    vi.stubGlobal('Path2D', FakePath2D);
    try {
      const changed = arcs.map((a) => ({
        ...a,
        diff: a.id === 20 ? { status: 'added' as const, base: null, delta: 5e9, removed: null } : null,
      }));
      const l = buildSunburstLayout(changed, root, 2, 800, 800);
      const { ctx } = stubContext();
      paintSunburst(ctx, l, look('light', 'depth'), colors, { grow: '#9a3412', shrink: '#17663a', halo: '#ffffff' });
      paintSunburstHighlights(ctx, l, 3, true, 4, [0, 3], {
        accent: '#ffffff',
        hoverFill: '#ffffff',
        hoverLine: '#ffffff',
        selectedInner: '#000000',
        queued: '#ff0000',
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('skips marks and labels for arcs dimmed by the Changes legend', () => {
    vi.stubGlobal('Path2D', FakePath2D);
    try {
      const changed = arcs.map((a) => {
        if (a.id === 20) return { ...a, diff: { status: 'added' as const, base: null, delta: 2048, removed: null } };
        if (a.id === 21) return { ...a, diff: { status: 'shrunk' as const, base: 4096, delta: -1024, removed: null } };
        return a;
      });
      const l = buildSunburstLayout(changed, root, 1, 400, 400);
      const strokes: string[] = [];
      const texts: string[] = [];
      const ctx = new Proxy(
        {},
        {
          get: (_t, prop: string) => {
            if (prop === 'measureText') return (t: string) => ({ width: t.length * 6 });
            return (...args: unknown[]) => {
              if (prop === 'fillText') texts.push(String(args[0]));
            };
          },
          set: (_t, prop: string, value: unknown) => {
            if (prop === 'strokeStyle') strokes.push(String(value));
            return true;
          },
        },
      ) as unknown as CanvasRenderingContext2D;
      paintSunburst(ctx, l, look('dark', 'diff', 'shrunk'), colors, { grow: '#9a3412', shrink: '#17663a', halo: '#ffffff' });
      expect(strokes).toContain('#17663a');
      expect(strokes).not.toContain('#9a3412');
      expect(texts).toContain('n21  \u22121.0 KB');
      expect(texts).not.toContain('n20');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('builds and hit-tests a 20 000 arc layout quickly', () => {
    const many: SunburstArc[] = [];
    for (let i = 0; i < 20_000; i += 1) {
      many.push(arc(100 + i, 1, 1, (i * TAU) / 20_000, ((i + 1) * TAU) / 20_000, false));
    }
    const t0 = performance.now();
    const l = buildSunburstLayout(many, root, 1, 800, 800);
    for (let i = 0; i < 1000; i += 1) sunburstHitTest(l, 400 + (i % 50), 100 + (i % 7));
    expect(performance.now() - t0).toBeLessThan(500);
    const hit = sunburstHitTest(l, 400, 400 - l.hole - 2);
    expect(hit.zone).toBe('arc');
  });
});
