import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { handleQuitShortcut } from './quitShortcut';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn().mockResolvedValue(undefined) }));

function key(overrides: KeyboardEventInit & { target?: EventTarget | null; isComposing?: boolean } = {}) {
  const { target = null, isComposing = false, ...modifiers } = overrides;
  const event = Object.assign(new Event('keydown', { cancelable: true }), {
    key: 'q',
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    isComposing,
    ...modifiers,
  });
  Object.defineProperty(event, 'target', { value: target, configurable: true });
  return event;
}

describe('Quit ByteForest', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([false, true])('invokes quit_app for the platform shortcut (mac=%s)', (mac) => {
    const event = key({ ctrlKey: !mac, metaKey: mac });
    expect(handleQuitShortcut(event, mac)).toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(invoke).toHaveBeenCalledExactlyOnceWith('quit_app');
  });

  it('works on a Russian layout', () => {
    expect(handleQuitShortcut(key({ key: 'й', code: 'KeyQ', ctrlKey: true }), false)).toBe(true);
    expect(invoke).toHaveBeenCalledExactlyOnceWith('quit_app');
  });

  it('ignores unrelated, extra-modifier and repeated keys', () => {
    for (const event of [
      key(),
      key({ metaKey: true }),
      key({ ctrlKey: true, shiftKey: true }),
      key({ ctrlKey: true, key: 'w' }),
      key({ ctrlKey: true, repeat: true }),
    ]) {
      handleQuitShortcut(event, false);
    }
    expect(invoke).not.toHaveBeenCalled();
  });

  it('does not fire while typing in form inputs, contentEditable elements, or IME composition', () => {
    const typingTargets = [
      { tagName: 'INPUT' },
      { tagName: 'TEXTAREA' },
      { tagName: 'SELECT' },
      { tagName: 'DIV', isContentEditable: true },
    ] as unknown as EventTarget[];
    for (const target of typingTargets) {
      const winEvent = key({ ctrlKey: true, target });
      const macEvent = key({ metaKey: true, target });
      expect(handleQuitShortcut(winEvent, false)).toBe(false);
      expect(handleQuitShortcut(macEvent, true)).toBe(false);
      expect(winEvent.defaultPrevented).toBe(false);
    }
    const composing = key({ ctrlKey: true, isComposing: true });
    expect(handleQuitShortcut(composing, false)).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('fires on non-typing elements such as buttons and workspace panels', () => {
    const target = { tagName: 'BUTTON', isContentEditable: false } as unknown as EventTarget;
    expect(handleQuitShortcut(key({ ctrlKey: true, target }), false)).toBe(true);
    expect(invoke).toHaveBeenCalledExactlyOnceWith('quit_app');
  });
});
