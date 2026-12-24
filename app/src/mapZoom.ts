/** How a map shows the way from one folder to another. */

/** What a map draws: the last folder of `path`, which leads there from the scanned location. */
export interface Place {
  path: readonly number[];
  /** Whether a folder can be seen in it. */
  shows(id: number): boolean;
}

/**
 * The folder in the drawing of the outer one of two that grows to the inner one or that this
 * shrinks to: the inner one itself, or the closest on the way to it that is drawn. Null when
 * neither of the two contains the other.
 */
export function zoomBetween(from: Place, to: Place): { inwards: boolean; folder: number } | null {
  const inwards = to.path.length > from.path.length;
  const [outer, inner] = inwards ? [from, to] : [to, from];
  // Nothing of the way to a folder elsewhere is drawn.
  const folder = inner.path.slice(outer.path.length).reverse().find((id) => outer.shows(id));
  return folder === undefined ? null : { inwards, folder };
}

/** One change from a drawing to the next one. */
export interface Stage<L> {
  before: L;
  after: L;
  /** The folder that `zoomBetween` found, and whether it is opened, not left. */
  folder: number;
  inwards: boolean;
  /** Holds the canvases of the map, where `after` is about to replace `before`. */
  drawing: HTMLElement;
  /** What was to be seen until now. It lies over everything and has to fade away. */
  picture: HTMLCanvasElement;
  timing: { duration: number; easing: string };
}

/** One more canvas on a map, for as long as a change takes. */
export function addedCanvas({ width, height, dpr }: { width: number; height: number; dpr: number }): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.className = 'treemap-layer';
  canvas.width = width;
  canvas.height = height;
  canvas.style.width = `${width / dpr}px`;
  canvas.style.height = `${height / dpr}px`;
  return canvas;
}

/** How one kind of map shows the way. */
export interface MapZoom<L> {
  /** The folder of a drawing. */
  folder(layout: L): number | undefined;
  shows(layout: L, id: number): boolean;
  /**
   * Starts everything from where it is now, which can be half way of the last change. A canvas
   * that it adds lies beside `drawing`, and like the picture it is gone when all has ended.
   */
  play(stage: Stage<L>): Animation[];
}
