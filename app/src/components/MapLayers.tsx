import { useEffect, useRef } from 'react';
import { useCanvasFontsReady } from '../hooks/useCanvasFontsReady';
import { useMapZoom } from '../hooks/useMapZoom';
import { useAccent, useBackground, useEffectiveTheme } from '../hooks/useSettings';
import type { MapZoom } from '../mapZoom';

/** Paints on a canvas; `token` reads a color of the theme. */
export type Paint = (ctx: CanvasRenderingContext2D, token: (name: string) => string) => void;

/** Size of a drawing in device pixels, and how many of them make a CSS pixel. */
export interface DrawingSize {
  width: number;
  height: number;
  dpr: number;
}

function draw(canvas: HTMLCanvasElement | null, size: DrawingSize | null, paint: Paint | null) {
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx) return;
  if (!size || !paint) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return;
  }
  // Setting the size takes a new buffer, so not for every move of the pointer.
  if (canvas.width !== size.width) canvas.width = size.width;
  if (canvas.height !== size.height) canvas.height = size.height;
  const css = getComputedStyle(canvas);
  ctx.save();
  paint(ctx, (name) => css.getPropertyValue(name).trim());
  ctx.restore();
}

/**
 * The two canvases of a map. `paint` draws everything and `marks`, on the upper one, only what
 * is pointed at, selected or on the cleanup list. Each is drawn again when its function or the
 * look of the app is another one. `zoom` shows the way from one folder to the next.
 */
export function MapLayers<L extends DrawingSize>({ layout, zoom, paint, marks }: {
  layout: L | null;
  zoom: MapZoom<L>;
  paint: Paint | null;
  marks: Paint | null;
}) {
  const layers = useRef<HTMLDivElement>(null);
  const lower = useRef<HTMLCanvasElement>(null);
  const upper = useRef<HTMLCanvasElement>(null);
  const theme = useEffectiveTheme();
  const background = useBackground();
  const accent = useAccent();
  const fontsReady = useCanvasFontsReady();

  // First, because it needs what is still drawn.
  useMapZoom(layers, layout, zoom);
  useEffect(() => draw(lower.current, layout, paint), [layout, paint, theme, background, fontsReady]);
  useEffect(() => draw(upper.current, layout, marks), [layout, marks, theme, background, accent]);

  const style = { width: layout ? layout.width / layout.dpr : 0, height: layout ? layout.height / layout.dpr : 0 };
  return (
    <div ref={layers} className="treemap-layers" style={style}>
      <canvas ref={lower} className="treemap-layer" style={style} />
      <canvas ref={upper} className="treemap-layer" style={style} />
    </div>
  );
}
