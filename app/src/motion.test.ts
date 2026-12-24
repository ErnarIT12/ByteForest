/// <reference types="node" />
import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { leaveFading, motionMs, watchLastInput } from './motion';

afterEach(() => vi.unstubAllGlobals());

describe('motion in the styles', () => {
  const folder = new URL('.', import.meta.url);
  const styles = readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.css'))
    .map((name) => ({ name, css: readFileSync(new URL(name, folder), 'utf8').replace(/\/\*[^]*?\*\//g, '') }));
  /** Every value of a property, with the file it is in. */
  const values = (property: string) => styles.flatMap(({ name, css }) =>
    [...css.matchAll(new RegExp(`(?<![\\w-])${property}:\\s*([^;}]+)`, 'g'))].map(([, value]) => ({ name, value })));
  const tokens = (selector: string) => styles.flatMap(({ css }) =>
    css.split(`${selector} {`).slice(1).flatMap((rest) => rest.split('}')[0].match(/--(ease-ui|ease-fade|press): [^;]+/g) ?? []));

  it('takes its time from the tokens: fades from the one that stays when nothing is to move', () => {
    const strays = values('transition').flatMap(({ name, value }) => value
      .split(/,(?![^(]*\))/)
      .map((part) => part.trim())
      .filter((part) => !/^(none|opacity var\(--ease-fade\)( \d+ms)?|(?!opacity\b)[a-z-]+ var\(--ease-ui\))$/.test(part))
      .map((part) => `${name}: ${part}`));
    expect(strays).toEqual([]);
  });

  it('only spins where something is going on, everything else can be turned back half way', () => {
    expect(values('animation').map(({ value }) => value.split(' ')[0]).sort()).toEqual(['none', 'none', 'spin']);
  });

  it('is off for the keyboard, and only fades are left for those who want less of it', () => {
    expect(tokens(':root')).toEqual([
      '--ease-ui: 150ms var(--ease-curve)', '--ease-fade: 150ms var(--ease-curve)', '--press: scale(0.97)',
    ]);
    expect(tokens(':root[data-keyboard]')).toEqual(['--ease-ui: 0s', '--ease-fade: 0s', '--press: none']);
    expect(tokens(':root[data-reduced-motion="true"]')).toEqual(['--ease-ui: 0s', '--press: none']);
    expect(tokens(':root:not([data-reduced-motion="false"])')).toEqual(['--ease-ui: 0s', '--press: none']);
  });
});

describe('the last input', () => {
  it('is the keyboard until the pointer presses or turns something', () => {
    const attributes = new Set<string>();
    const window = new EventTarget();
    vi.stubGlobal('window', window);
    vi.stubGlobal('document', { documentElement: {
      toggleAttribute: (name: string, on: boolean) => (on ? attributes.add(name) : attributes.delete(name)),
    } });
    const after = (type: string) => {
      window.dispatchEvent(new Event(type));
      return attributes.has('data-keyboard');
    };
    const stop = watchLastInput();
    expect(after('keydown')).toBe(true);
    // Rows move below a pointer that lies still.
    expect(after('pointermove')).toBe(true);
    expect(after('pointerdown')).toBe(false);
    expect(after('keydown')).toBe(true);
    expect(after('wheel')).toBe(false);
    stop();
    expect(after('keydown')).toBe(false);
  });
});

describe('the time for a movement', () => {
  it('is what the token says in that moment', () => {
    let value = '150ms cubic-bezier(0.22, 1, 0.36, 1)';
    vi.stubGlobal('document', { documentElement: {} });
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => value }));
    expect(motionMs('--ease-ui')).toBe(150);
    // The build shortens it.
    value = '.15s cubic-bezier(0.22, 1, 0.36, 1)';
    expect(motionMs('--ease-ui')).toBe(150);
    value = '0s';
    expect(motionMs('--ease-ui')).toBe(0);
    value = '';
    expect(motionMs('--ease-fade')).toBe(0);
  });
});

describe('something that closes', () => {
  /** Closes something that is half way in, or as visible as `opacity` says, while a fade takes `fade`. */
  const close = (fade: string, opacity = '0.4') => {
    const animation: { onfinish?: () => void } = {};
    const parts = [{ scrollTop: 0 }, { scrollTop: 0 }];
    const copy = {
      inert: false, scrollTop: 0, style: { transform: '' }, classList: { add: vi.fn() },
      querySelectorAll: () => parts, animate: vi.fn(() => animation), remove: vi.fn(),
    };
    const append = vi.fn();
    vi.stubGlobal('document', { documentElement: {}, body: { append } });
    vi.stubGlobal('getComputedStyle', () => ({
      opacity, transform: 'matrix(0.98, 0, 0, 0.98, 0, 0)',
      getPropertyValue: (name: string) => (name === '--ease-curve' ? 'cubic-bezier(0.22, 1, 0.36, 1)' : fade),
    }));
    leaveFading({
      scrollTop: 12, querySelectorAll: () => [{ scrollTop: 0 }, { scrollTop: 64 }], cloneNode: () => copy,
    } as unknown as HTMLElement);
    return { animation, append, copy, parts };
  };

  it('fades from how it looks in that moment, as a picture that nothing reaches', () => {
    const { animation, append, copy, parts } = close('150ms cubic-bezier(0.22, 1, 0.36, 1)');
    expect(append).toHaveBeenCalledExactlyOnceWith(copy);
    expect(copy.inert).toBe(true);
    expect(copy.classList.add).toHaveBeenCalledWith('leaving');
    expect(copy.style.transform).toBe('matrix(0.98, 0, 0, 0.98, 0, 0)');
    expect(copy.animate).toHaveBeenCalledWith({ opacity: ['0.4', '0'] },
      { duration: 100, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    // What was scrolled stays where it was.
    expect([copy, ...parts].map(({ scrollTop }) => scrollTop)).toEqual([12, 0, 64]);
    expect(copy.remove).not.toHaveBeenCalled();
    animation.onfinish?.();
    expect(copy.remove).toHaveBeenCalledOnce();
  });

  it('is gone at once when nothing fades or it was not to be seen yet', () => {
    expect(close('0s').append).not.toHaveBeenCalled();
    expect(close('150ms cubic-bezier(0.22, 1, 0.36, 1)', '0').append).not.toHaveBeenCalled();
  });
});
