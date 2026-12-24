import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeOutside, menuBeside, menuClosedOn } from './menuButton';

describe('closeOutside', () => {
  const entry = {} as Node;
  const menu = { contains: (node: Node) => node === entry } as unknown as Node;
  /** How often the menu is closed by an event of `type` at `target`. */
  const closes = (type: string, target?: Node) => {
    vi.stubGlobal('window', new EventTarget());
    const close = vi.fn();
    const stop = closeOutside(() => menu, close);
    const event = new Event(type);
    if (target) Object.defineProperty(event, 'target', { value: target });
    window.dispatchEvent(event);
    stop();
    window.dispatchEvent(new Event(type));
    return close.mock.calls.length;
  };
  afterEach(() => vi.unstubAllGlobals());

  it('ends with whatever the user does elsewhere, but not with a press on an entry', () => {
    expect(['pointerdown', 'wheel', 'resize', 'blur'].map((type) => closes(type))).toEqual([1, 1, 1, 1]);
    expect(closes('pointerdown', entry)).toBe(0);
  });

  it('stays when a list scrolls by itself, as the tree does to an item just selected on the map', () => {
    expect(closes('scroll')).toBe(0);
  });
});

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
