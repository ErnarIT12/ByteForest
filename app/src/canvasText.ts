/** Text on the canvases of the maps, as much of it as there is room for. */
import { formatBytes } from './format';
import { spellControls } from './names';

type Measure = Pick<CanvasRenderingContext2D, 'measureText'>;

/** A name, cut at the end with "…" if it has to be, or "" when nothing of it fits `maxW`. */
export function fitName(ctx: Measure, name: string, maxW: number): string {
  const text = spellControls(name);
  if (ctx.measureText(text).width <= maxW) return text;
  const characters = [...text];
  const cut = (count: number) => `${characters.slice(0, count).join('')}…`;
  let lo = 0;
  let hi = characters.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(cut(mid)).width <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return lo === 0 ? '' : cut(lo);
}

/** A size, without its decimal if only that fits `maxW`, or "": part of a number is another number. */
export function fitSize(ctx: Measure, bytes: number, maxW: number): string {
  return [1, 0].map((decimals) => formatBytes(bytes, decimals))
    .find((text) => ctx.measureText(text).width <= maxW) ?? '';
}
