interface Point { x: number; y: number }
interface Size { width: number; height: number }

/** Distance from the pointer, so that it hides nothing. */
const GAP = 14;

/** Whether the box goes before the pointer, not behind it. */
function goesBefore(at: number, length: number, view: number, keepClear: number | undefined): boolean {
  if (keepClear === undefined) return at > view / 2;
  const roomBefore = at - GAP - length >= 0;
  const roomBehind = at + GAP + length <= view;
  return at < keepClear ? roomBefore || !roomBehind : roomBefore && !roomBehind;
}

/**
 * Style of a box beside the pointer that stays inside of the window: on the side with more room
 * or, if there is one, away from a point that is to stay in sight.
 */
export function besidePointer({ x, y }: Point, box: Size, view: Size, keepClear?: Point) {
  return {
    ...(goesBefore(x, box.width, view.width, keepClear?.x) ? { right: view.width - x + GAP } : { left: x + GAP }),
    ...(goesBefore(y, box.height, view.height, keepClear?.y) ? { bottom: view.height - y + GAP } : { top: y + GAP }),
  };
}
