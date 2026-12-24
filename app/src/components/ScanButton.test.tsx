import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const { state, scans } = vi.hoisted(() => ({
  state: { now: {} as Record<string, unknown> },
  scans: {
    runScan: vi.fn(async () => {}), stopScan: vi.fn(), refresh: vi.fn(), chooseFolderAndScan: vi.fn(),
  },
}));
vi.mock('../store', () => ({
  useAppStore: Object.assign((pick: (s: unknown) => unknown) => pick(state.now), { getState: () => state.now }),
}));
vi.mock('../scanController', () => scans);

import { OnceButton } from './OnceButton';
import { ScanButton } from './ScanButton';

/** `C:` is chosen and on the screen. */
const show = (over: Record<string, unknown> = {}) => {
  state.now = {
    isMac: false, scanning: false, target: 'C', resultTarget: 'C:', resultSource: { kind: 'live' }, ...over,
  };
};
const button = (over?: Record<string, unknown>) => {
  show(over);
  return renderToStaticMarkup(<ScanButton compact />);
};
/** A click on the button that stands there now, which is the `detail`-th one in a row. */
const click = (detail: number) => OnceButton(ScanButton({}).props).props.onClick({ detail });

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

  it('does not take the second click of a double click for the wish to stop the scan', () => {
    show();
    click(1);
    expect(scans.runScan).toHaveBeenCalledExactlyOnceWith('C:');
    show({ scanning: true });
    click(2);
    expect(scans.stopScan).not.toHaveBeenCalled();
    click(1);
    expect(scans.stopScan).toHaveBeenCalledOnce();
  });
});
