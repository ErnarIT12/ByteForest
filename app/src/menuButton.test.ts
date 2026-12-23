import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { menuBeside, menuClosedOn } from './menuButton';

describe('menuBeside', () => {
  const icon = {} as Node;
  const box = { left: 20, top: 100, bottom: 132 };
  const button = {
    contains: (node: Node) => node === icon,
    getBoundingClientRect: () => box,
  } as unknown as Element;
  const other = { contains: () => false, getBoundingClientRect: () => box } as unknown as Element;
  let released: (() => void)[];

  beforeEach(() => {
    vi.useFakeTimers();
    released = [];
    vi.stubGlobal('window', {
      addEventListener: (_: string, listener: () => void) => released.push(listener),
      setTimeout: globalThis.setTimeout,
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('opens it below the button, or above where there is no room', () => {
    expect(menuBeside(button)).toEqual({ x: 20, y: 136, above: 96 });
  });

  it('lets a second press close it, and a third one open it again', () => {
    menuClosedOn(icon);
    released[0]();
    // The click comes after the pointer went up, but before anything that waits.
    expect(menuBeside(button)).toBeNull();
    vi.runAllTimers();
    expect(menuBeside(button)).not.toBeNull();
  });

  it('opens at once when another button has closed the last one', () => {
    menuClosedOn(icon);
    expect(menuBeside(other)).not.toBeNull();
    released[0]();
    vi.runAllTimers();
  });
});
