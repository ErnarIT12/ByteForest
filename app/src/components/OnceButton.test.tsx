import { describe, expect, it, vi } from 'vitest';
import { OnceButton } from './OnceButton';

describe('OnceButton', () => {
  it('counts a click and a key, but not the second click of a double click', () => {
    const onPress = vi.fn();
    const { onClick } = OnceButton({ onPress }).props;
    // The browser counts the clicks in a row; a key is none.
    onClick({ detail: 0 });
    onClick({ detail: 1 });
    expect(onPress).toHaveBeenCalledTimes(2);
    onClick({ detail: 2 });
    onClick({ detail: 3 });
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it('lets a held key press it only once', () => {
    const { onKeyDown } = OnceButton({ onPress: vi.fn() }).props;
    const preventDefault = vi.fn();
    onKeyDown({ repeat: false, preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
    onKeyDown({ repeat: true, preventDefault });
    expect(preventDefault).toHaveBeenCalled();
  });
});
