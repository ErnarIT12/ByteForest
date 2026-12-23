import { describe, expect, it } from 'vitest';
import { isTypingTarget, pressedLetter } from './keys';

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
    expect(isTypingTarget(null)).toBe(false);
    expect(isTypingTarget({ tagName: 'BUTTON' } as unknown as EventTarget)).toBe(false);
  });
});
