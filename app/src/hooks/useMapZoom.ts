import { useEffect, useRef, type RefObject } from 'react';
import { addedCanvas, zoomBetween, type MapZoom, type Place } from '../mapZoom';
import { curve, motionMs } from '../motion';
import { useAppStore } from '../store';

/** Long enough to see where it goes. Half of the time it is nearly there. */
const ZOOM_MS = 250;

/** One picture of what a map shows in this moment, half way of a change too. */
function photograph(frame: HTMLElement, { width, height }: HTMLCanvasElement, dpr: number) {
  const picture = addedCanvas({ width, height, dpr });
  // It is only there while it fades.
  picture.style.opacity = '0';
  const ctx = picture.getContext('2d');
  if (!ctx) return picture;
  ctx.fillStyle = getComputedStyle(frame).backgroundColor;
  ctx.fillRect(0, 0, width, height);
  for (const layer of frame.querySelectorAll(':scope > .treemap-layers, :scope > canvas')) {
    const { opacity, transform } = getComputedStyle(layer);
    const { a, d, e, f } = new DOMMatrixReadOnly(transform);
    ctx.globalAlpha = Number(opacity);
    ctx.setTransform(a, 0, 0, d, e * dpr, f * dpr);
    for (const canvas of layer instanceof HTMLCanvasElement ? [layer] : layer.querySelectorAll('canvas')) {
      ctx.drawImage(canvas, 0, 0);
    }
  }
  return picture;
}

/**
 * Shows the way when `layout` is that of a folder in the last one or around it. Whatever moves,
 * the map itself is already the new one, and a further change starts from what is to be seen
 * then. It has to run before anything draws `layout`.
 */
export function useMapZoom<L extends { dpr: number }>(
  layers: RefObject<HTMLElement | null>,
  layout: L | null,
  zoom: MapZoom<L>,
): void {
  const last = useRef<(Place & { layout: L }) | null>(null);
  const motions = useRef<Animation[]>([]);

  useEffect(() => {
    const drawing = layers.current;
    const frame = drawing?.parentElement;
    const canvas = drawing?.querySelector('canvas');
    if (!frame || !canvas) return;
    const path = useAppStore.getState().focusPath.map(({ id }) => id);
    const before = last.current;
    const after = layout && zoom.folder(layout) === path.at(-1)
      ? { layout, path, shows: (id: number) => zoom.shows(layout, id) } : null;
    last.current = after;

    const extras = () => frame.querySelectorAll(':scope > canvas');
    const old = { motions: motions.current, extras: extras() };
    motions.current = [];
    const way = before && after && zoomBetween(before, after);
    const moves = motionMs('--ease-ui') > 0;
    const duration = moves ? ZOOM_MS : motionMs('--ease-fade');
    if (way && duration) {
      const picture = photograph(frame, canvas, after.layout.dpr);
      drawing.after(picture);
      const timing = { duration, easing: curve() };
      motions.current = moves
        ? zoom.play({ before: before.layout, after: after.layout, ...way, drawing, picture, timing })
        : [picture.animate({ opacity: [1, 0] }, timing)];
      motions.current[0].onfinish = () => extras().forEach((extra) => extra.remove());
    }
    old.motions.forEach((motion) => motion.cancel());
    old.extras.forEach((extra) => extra.remove());
  }, [layers, layout, zoom]);
}
