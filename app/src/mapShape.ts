/** What is drawn on a map, as the pointer and the keyboard see it: things by index. */
import type { Crumb } from './store';
import { largestChildArc, parentArc, siblingArc } from './sunburstNav';
import { arcRadii, isNodeArc, sunburstCrumbsTo, sunburstHitTest, type SunburstLayout } from './sunburstPaint';
import { largestChild, nearestSibling } from './treemapNav';
import { crumbsTo, hitTest, type TreemapLayout } from './treemapPaint';

/** Index of nothing, and that of the middle of the sunburst, which leads one folder up. */
export const NOTHING = -1;
export const MIDDLE = -2;

export type ArrowKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';

export interface MapShape {
  /** The folder that is drawn. For a moment it can still be the last one that was open. */
  rootId: number;
  /** What lies under a point, in CSS pixels from the corner of the map. */
  at(x: number, y: number): number;
  /** The item of an index; null for what stands for no single one. */
  item(i: number): { id: number; is_dir: boolean } | null;
  /** The way from the scanned location over the open folder to an item. */
  way(i: number, focusPath: Crumb[]): Crumb[];
  /** Where an arrow key leads; from nothing to the largest item. */
  next(i: number, key: ArrowKey): number;
  /** The middle of an item, in CSS pixels from the corner of the map. */
  middle(i: number): { x: number; y: number };
}

const DIRECTIONS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' } as const;

export function treemapShape(layout: TreemapLayout): MapShape {
  const { rects, index, dpr } = layout;
  /** The next item in a direction, in the same folder or else beside the closest one that has one. */
  const beside = (i: number, key: ArrowKey): number => {
    for (let from = i; from > 0; from = index.get(rects[from].parent ?? NOTHING) ?? 0) {
      const next = nearestSibling(rects, from, DIRECTIONS[key]);
      if (next !== NOTHING) return next;
    }
    return NOTHING;
  };
  return {
    rootId: rects[0]?.id ?? NOTHING,
    // The first rectangle is the open folder itself.
    at: (x, y) => Math.max(NOTHING, hitTest(layout, x * dpr, y * dpr) || NOTHING),
    item: (i) => (i > 0 ? rects[i] : null),
    way: (i, focusPath) => crumbsTo(layout, i, focusPath),
    next: (i, key) => (i > 0 ? beside(i, key) : largestChild(rects)),
    middle: (i) => ({ x: (rects[i].x + rects[i].w / 2) / dpr, y: (rects[i].y + rects[i].h / 2) / dpr }),
  };
}

export function sunburstShape(layout: SunburstLayout): MapShape {
  const { arcs, dpr } = layout;
  return {
    rootId: layout.root.id,
    at: (x, y) => {
      const hit = sunburstHitTest(layout, x * dpr, y * dpr);
      return hit.zone === 'arc' ? hit.index : hit.zone === 'center' ? MIDDLE : NOTHING;
    },
    item: (i) => (isNodeArc(layout, i) ? arcs[i] : null),
    way: (i, focusPath) => sunburstCrumbsTo(layout, i, focusPath),
    next: (i, key) => {
      if (i < 0 || key === 'ArrowDown') return largestChildArc(layout, i < 0 ? NOTHING : i);
      if (key === 'ArrowUp') return parentArc(layout, i);
      return siblingArc(layout, i, key === 'ArrowLeft' ? -1 : 1);
    },
    middle: (i) => {
      const { r0, r1 } = arcRadii(layout, i);
      const angle = (arcs[i].start + arcs[i].end) / 2 - Math.PI / 2;
      const radius = (r0 + r1) / 2;
      return {
        x: (layout.cx + radius * Math.cos(angle)) / dpr,
        y: (layout.cy + radius * Math.sin(angle)) / dpr,
      };
    },
  };
}
