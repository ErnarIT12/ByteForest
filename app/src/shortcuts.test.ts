import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), quitApp: vi.fn() }));

import type { NodeDetails } from './api';
import { useFileActions } from './fileActions';
import { handleShortcut } from './shortcuts';
import { useAppStore } from './store';

const crumbs = [{ id: 0, name: 'C:' }, { id: 1, name: 'Users' }, { id: 2, name: 'Demo' }];

function press(init: Partial<KeyboardEvent> = {}) {
  const event = new Event('keydown', { cancelable: true });
  const values = { key: 'Backspace', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...init };
  for (const [name, value] of Object.entries(values)) Object.defineProperty(event, name, { value });
  handleShortcut(event as unknown as KeyboardEvent);
  return event.defaultPrevented;
}
const focus = () => useAppStore.getState().focusId;

beforeEach(() => {
  useAppStore.getState().reset();
  useAppStore.setState({ resultView: 'map', focusId: 2, focusPath: crumbs });
  useFileActions.setState({ confirm: null });
});

describe('Backspace', () => {
  it('goes up one folder on the map', () => {
    expect(press()).toBe(true);
    expect(focus()).toBe(1);
  });

  it('does nothing where no map is to be seen', () => {
    for (const resultView of ['overview', 'files', 'dupes', 'history', 'cleanup', 'settings'] as const) {
      useAppStore.setState({ resultView });
      expect(press()).toBe(false);
    }
    expect(focus()).toBe(2);
  });

  it('belongs to text fields, to open questions and to views that took it already', () => {
    press({ target: { tagName: 'INPUT' } as unknown as EventTarget });
    press({ ctrlKey: true });
    press({ metaKey: true });
    press({ defaultPrevented: true });
    useFileActions.setState({ confirm: { scanId: 1, details: {} as NodeDetails, busy: false } });
    press();
    expect(focus()).toBe(2);
  });
});
