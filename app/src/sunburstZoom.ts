import type { MapLook } from './mapColors';
import { addedCanvas, type MapZoom } from './mapZoom';
import { foldedInto, halfWay, openFan, paintFan, type Fan, type SunburstLayout } from './sunburstPaint';

/** How far an animation is on its curve; null when it is over. */
const progress = (motion: Animation) => motion.effect?.getComputedTiming().progress ?? null;

/** The old picture does not move, so it makes way for what does. */
const EARLY = { offset: [0, 0.6, 1] };
/** The names come and the arcs go when nearly everything is in its place. */
const LATE = { offset: [0, 0.9, 1] };

/** The arc of a folder opens like a fan to the whole circle, or this folds up to it. */
export function sunburstZoom(look: MapLook): MapZoom<SunburstLayout> {
  let last: { layout: SunburstLayout; from: Fan; to: Fan; motion: Animation } | null = null;
  return {
    folder: ({ root }) => root.id,
    shows: ({ index }, id) => index.has(id),
    play({ before, after, folder, inwards, drawing, picture, timing }) {
      const done = last?.layout === before ? progress(last.motion) : null;
      const now = last && done !== null ? halfWay(last.from, last.to, done) : openFan(before);
      const moving = inwards ? after : before;
      const from = inwards ? foldedInto(before, folder, now) : now;
      const to = inwards ? openFan(after) : foldedInto(after, folder, openFan(after));

      const canvas = addedCanvas(moving);
      if (inwards) drawing.before(canvas);
      else {
        canvas.style.opacity = '0';
        drawing.after(canvas);
      }
      const motion = inwards
        ? drawing.animate({ opacity: [0, 0, 1], ...LATE }, timing)
        : canvas.animate({ opacity: [1, 1, 0], ...LATE }, timing);
      last = { layout: moving, from, to, motion };

      const ctx = canvas.getContext('2d');
      const css = getComputedStyle(drawing);
      const colors = {
        background: css.getPropertyValue('--tm-bg').trim(),
        centerFill: css.getPropertyValue('--surface-raised').trim(),
      };
      const draw = () => {
        const p = progress(motion);
        if (!ctx || p === null) return;
        paintFan(ctx, moving, halfWay(from, to, p), look, colors);
        requestAnimationFrame(draw);
      };
      draw();
      return [motion, picture.animate({ opacity: [1, 0, 0], ...EARLY }, timing)];
    },
  };
}
