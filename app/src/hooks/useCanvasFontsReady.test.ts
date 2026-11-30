import { describe, expect, it, vi } from 'vitest';
import { subscribeCanvasFonts } from './useCanvasFontsReady';

describe('subscribeCanvasFonts', () => {
  it('notifies when fonts.ready resolves and on loadingdone, then stops after cleanup', async () => {
    let resolveReady!: () => void;
    const ready = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });
    const listeners = new Set<EventListener>();
    const fonts = {
      ready,
      addEventListener: vi.fn((type: string, fn: EventListener) => {
        if (type === 'loadingdone') listeners.add(fn);
      }),
      removeEventListener: vi.fn((type: string, fn: EventListener) => {
        if (type === 'loadingdone') listeners.delete(fn);
      }),
    };

    const onReady = vi.fn();
    const unsubscribe = subscribeCanvasFonts(fonts, onReady);

    resolveReady();
    await ready;
    expect(onReady).toHaveBeenCalledTimes(1);

    for (const fn of listeners) fn(new Event('loadingdone'));
    expect(onReady).toHaveBeenCalledTimes(2);

    unsubscribe();
    expect(fonts.removeEventListener).toHaveBeenCalledWith('loadingdone', expect.any(Function));
    expect(listeners.size).toBe(0);
  });

  it('ignores ready resolution after cleanup and tolerates missing document.fonts', async () => {
    let resolveReady!: () => void;
    const ready = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });
    const onReady = vi.fn();
    const unsubscribe = subscribeCanvasFonts({ ready }, onReady);
    unsubscribe();
    resolveReady();
    await ready;
    expect(onReady).not.toHaveBeenCalled();
    expect(() => subscribeCanvasFonts(undefined, onReady)()).not.toThrow();
  });
});
