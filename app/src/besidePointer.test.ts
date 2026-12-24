import { describe, expect, it } from 'vitest';
import { besidePointer } from './besidePointer';

const view = { width: 1000, height: 700 };
const box = { width: 280, height: 160 };

describe('besidePointer', () => {
  it('puts the box where the window has more room', () => {
    expect(besidePointer({ x: 100, y: 100 }, box, view)).toEqual({ left: 114, top: 114 });
    expect(besidePointer({ x: 900, y: 600 }, box, view)).toEqual({ right: 114, bottom: 114 });
  });

  it('keeps away from a point that has something to read, as far as there is room', () => {
    const keepClear = { x: 500, y: 350 };
    expect(besidePointer({ x: 420, y: 300 }, box, view, keepClear)).toEqual({ right: 594, bottom: 414 });
    expect(besidePointer({ x: 560, y: 400 }, box, view, keepClear)).toEqual({ left: 574, top: 414 });
    // To the left of 200 and above 100 the box would leave the window.
    expect(besidePointer({ x: 200, y: 100 }, box, view, keepClear)).toEqual({ left: 214, top: 114 });
    expect(besidePointer({ x: 900, y: 690 }, box, view, { x: 800, y: 600 })).toEqual({ right: 114, bottom: 24 });
  });
});
