import type { MapZoom } from './mapZoom';
import type { TreemapLayout } from './treemapPaint';

/** A place on the map, in CSS pixels. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The CSS transform, from the corner of the map, that lays one box over another. */
export function over(box: Box, target: Box): string {
  const sx = target.w / box.w;
  const sy = target.h / box.h;
  return `translate(${target.x - box.x * sx}px, ${target.y - box.y * sy}px) scale(${sx}, ${sy})`;
}

function tile({ rects, index, dpr }: TreemapLayout, id: number): Box {
  const { x, y, w, h } = rects[index.get(id) ?? 0];
  return { x: x / dpr, y: y / dpr, w: w / dpr, h: h / dpr };
}

const whole = ({ width, height, dpr }: TreemapLayout): Box => ({ x: 0, y: 0, w: width / dpr, h: height / dpr });

/** The rectangle of a folder grows to the whole map, or this shrinks to it: in both drawings at once. */
export const treemapZoom: MapZoom<TreemapLayout> = {
  folder: ({ rects }) => rects[0]?.id,
  shows: ({ index }, id) => index.has(id),
  play({ before, after, folder, inwards, drawing, picture, timing }) {
    const from = inwards ? tile(before, folder) : whole(before);
    const to = inwards ? whole(after) : tile(after, folder);
    const { a, d, e, f } = new DOMMatrixReadOnly(getComputedStyle(drawing).transform);
    const seen = { x: e + from.x * a, y: f + from.y * d, w: from.w * a, h: from.h * d };
    return [
      picture.animate({ transform: [over(seen, seen), over(seen, to)], opacity: [1, 0] }, timing),
      drawing.animate({ transform: [over(to, seen), over(to, to)] }, timing),
    ];
  },
};
