import { describe, expect, it } from 'vitest';
import { ariaKeys, chordText, isPressed, isTypingTarget, pressedLetter, type Chord } from './keys';

describe('pressedLetter', () => {
  it('is the letter on the key, whatever its case', () => {
    expect(pressedLetter({ key: 'r', code: 'KeyR' })).toBe('r');
    expect(pressedLetter({ key: 'R', code: 'KeyR' })).toBe('r');
    // On a French keyboard the letter Q sits where others have A.
    expect(pressedLetter({ key: 'q', code: 'KeyA' })).toBe('q');
  });

  it('goes by the place of the key on layouts without Latin letters', () => {
    expect(pressedLetter({ key: 'к', code: 'KeyR' })).toBe('r');
    expect(pressedLetter({ key: 'ق', code: 'KeyR' })).toBe('r');
  });

  it('is nothing for other keys', () => {
    expect(pressedLetter({ key: 'F5', code: 'F5' })).toBeNull();
    expect(pressedLetter({ key: 'Enter', code: 'Enter' })).toBeNull();
    expect(pressedLetter({ key: '1', code: 'Digit1' })).toBeNull();
    expect(pressedLetter({ key: 'ж', code: 'Semicolon' })).toBeNull();
    expect(pressedLetter({ key: 'r' })).toBe('r');
  });
});

describe('isTypingTarget', () => {
  it('knows form controls and editable text', () => {
    for (const target of [
      { tagName: 'INPUT' }, { tagName: 'textarea' }, { tagName: 'SELECT' },
      { tagName: 'DIV', isContentEditable: true },
    ]) {
      expect(isTypingTarget(target as unknown as EventTarget)).toBe(true);
    }
    for (const type of ['', 'text', 'search', 'number', 'password']) {
      expect(isTypingTarget({ tagName: 'INPUT', type } as unknown as EventTarget)).toBe(true);
    }
    expect(isTypingTarget(null)).toBe(false);
    expect(isTypingTarget({ tagName: 'BUTTON' } as unknown as EventTarget)).toBe(false);
  });

  it('is not where nothing can be typed', () => {
    for (const type of ['checkbox', 'radio', 'range', 'button']) {
      expect(isTypingTarget({ tagName: 'INPUT', type } as unknown as EventTarget)).toBe(false);
    }
  });
});

describe('isPressed', () => {
  const press = (chord: Chord, init: Partial<KeyboardEvent>, isMac = false) => isPressed(
    { key: '', code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...init } as KeyboardEvent,
    chord,
    isMac,
  );
  const find = { key: 'f', mod: true };

  it('takes Ctrl, or Cmd on a Mac', () => {
    expect(press(find, { key: 'f', code: 'KeyF', ctrlKey: true })).toBe(true);
    expect(press(find, { key: 'f', code: 'KeyF', metaKey: true })).toBe(false);
    expect(press(find, { key: 'f', code: 'KeyF', metaKey: true }, true)).toBe(true);
    expect(press(find, { key: 'f', code: 'KeyF', ctrlKey: true }, true)).toBe(false);
  });

  it('takes no key that is held down besides', () => {
    for (const more of [{ altKey: true }, { shiftKey: true }, { metaKey: true }]) {
      expect(press(find, { key: 'f', code: 'KeyF', ctrlKey: true, ...more })).toBe(false);
    }
    expect(press(find, { key: 'f', code: 'KeyF' })).toBe(false);
    expect(press({ key: 'ArrowLeft', alt: true }, { key: 'ArrowLeft' })).toBe(false);
    expect(press({ key: 'ArrowLeft', alt: true }, { key: 'ArrowLeft', altKey: true })).toBe(true);
    expect(press({ key: 'Delete', shift: true }, { key: 'Delete', shiftKey: true })).toBe(true);
  });

  it('works on other keyboard layouts', () => {
    // Russian: letters and brackets have other letters on them.
    expect(press(find, { key: '\u0430', code: 'KeyF', ctrlKey: true })).toBe(true);
    expect(press({ key: '[', mod: true }, { key: '\u0445', code: 'BracketLeft', metaKey: true }, true)).toBe(true);
    // French: digits need Shift, and their keys have signs on them.
    const first = { key: '1', mod: true };
    expect(press(first, { key: '&', code: 'Digit1', ctrlKey: true })).toBe(true);
    expect(press(first, { key: '1', code: 'Digit1', ctrlKey: true, shiftKey: true })).toBe(true);
    // The number block.
    expect(press(first, { key: '1', code: 'Numpad1', ctrlKey: true })).toBe(true);
    // German: the slash is on the seven.
    const help = { key: '/', mod: true };
    expect(press(help, { key: '/', code: 'Digit7', ctrlKey: true, shiftKey: true })).toBe(true);
    expect(press(help, { key: '-', code: 'Slash', ctrlKey: true })).toBe(false);
  });

  it('is not the same key with Shift on layouts where that is another sign', () => {
    expect(press({ key: '1', mod: true }, { key: '!', code: 'Digit1', ctrlKey: true, shiftKey: true })).toBe(false);
    expect(press({ key: '/', mod: true }, { key: '?', code: 'Slash', ctrlKey: true, shiftKey: true })).toBe(false);
  });
});

describe('how keys are written', () => {
  it('follows the habits of each system', () => {
    const text = (chord: Chord) => [chordText(chord, false), chordText(chord, true)];
    expect(text({ key: 'q', mod: true })).toEqual(['Ctrl+Q', '\u2318Q']);
    expect(text({ key: 'ArrowLeft', alt: true })).toEqual(['Alt+\u2190', '\u2325\u2190']);
    expect(text({ key: 'Delete', shift: true })).toEqual(['Shift+Delete', '\u21e7\u2326']);
    expect(text({ key: 'F5' })).toEqual(['F5', 'F5']);
    expect(text({ key: ' ' })).toEqual(['Space', 'Space']);
    expect(text({ key: '[', mod: true })).toEqual(['Ctrl+[', '\u2318[']);
  });

  it('has a form for screen readers', () => {
    expect(ariaKeys([{ key: 'ArrowLeft', alt: true }, { key: 'BrowserBack' }], false)).toBe('Alt+ArrowLeft BrowserBack');
    expect(ariaKeys([{ key: '[', mod: true }], true)).toBe('Meta+[');
    expect(ariaKeys([{ key: '1', mod: true }], false)).toBe('Control+1');
    expect(ariaKeys([{ key: 'f', mod: true }], false)).toBe('Control+F');
    expect(ariaKeys([{ key: ' ', shift: true }], false)).toBe('Shift+Space');
  });
});
