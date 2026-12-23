/// <reference types="node" />
import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { motionMs, watchLastInput } from './motion';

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
    css.split(`${selector} {`).slice(1).flatMap((rest) => rest.split('}')[0].match(/--ease-(ui|fade): [^;]+/g) ?? []));

  it('takes its time from the tokens: fades from the one that stays when nothing is to move', () => {
    const strays = values('transition').flatMap(({ name, value }) => value
      .split(/,(?![^(]*\))/)
      .map((part) => part.trim())
      .filter((part) => !/^(opacity var\(--ease-fade\)( \d+ms)?|(?!opacity\b)[a-z-]+ var\(--ease-ui\))$/.test(part))
      .map((part) => `${name}: ${part}`));
    expect(strays).toEqual([]);
  });

  it('only spins where something is going on, everything else can be turned back half way', () => {
    expect(values('animation').map(({ value }) => value.split(' ')[0]).sort()).toEqual(['none', 'none', 'spin']);
  });

  it('is off for the keyboard, and only fades are left for those who want less of it', () => {
    expect(tokens(':root')).toEqual(['--ease-ui: 150ms var(--ease-curve)', '--ease-fade: 150ms var(--ease-curve)']);
    expect(tokens(':root[data-keyboard]')).toEqual(['--ease-ui: 0s', '--ease-fade: 0s']);
    expect(tokens(':root[data-reduced-motion="true"]')).toEqual(['--ease-ui: 0s']);
    expect(tokens(':root:not([data-reduced-motion="false"])')).toEqual(['--ease-ui: 0s']);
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
    value = '0s';
    expect(motionMs('--ease-ui')).toBe(0);
    value = '';
    expect(motionMs('--ease-fade')).toBe(0);
  });
});
