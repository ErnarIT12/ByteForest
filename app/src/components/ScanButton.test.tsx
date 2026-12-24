import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ now: {} as Record<string, unknown> }));
vi.mock('../store', () => ({
  useAppStore: Object.assign((pick: (s: unknown) => unknown) => pick(state.now), { getState: () => state.now }),
}));

import { ScanButton } from './ScanButton';

/** The button while `C:` is chosen and on the screen. */
const button = (over: Record<string, unknown> = {}) => {
  state.now = {
    isMac: false, scanning: false, target: 'C', resultTarget: 'C:', resultSource: { kind: 'live' }, ...over,
  };
  return renderToStaticMarkup(<ScanButton compact />);
};

describe('ScanButton', () => {
  it('tells the key that does the same', () => {
    expect(button()).toContain('title="Refresh scan (F5)"');
    expect(button()).toContain('aria-keyshortcuts="F5 ');
    expect(button({ isMac: true })).toContain('title="Refresh scan (⌘R)"');
  });

  it('promises no key where that does nothing: with a snapshot on the screen or another location', () => {
    for (const over of [{ resultSource: { kind: 'snapshot', created_unix_ms: 1 } }, { resultTarget: 'D:' }]) {
      expect(button(over)).not.toMatch(/F5|aria-keyshortcuts/);
    }
  });
});
