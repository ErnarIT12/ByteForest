import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Zustand reads `getInitialState()` during SSR; read the live store state in this unit test instead.
vi.mock('zustand', async (importOriginal) => {
  const actual = await importOriginal<typeof import('zustand')>();
  const wrap = <T extends { getState: () => unknown }>(api: T) =>
    Object.assign(
      (selector: (s: unknown) => unknown = (s) => s) => selector(api.getState()),
      api,
    );
  const create = (createState?: unknown) =>
    createState ? wrap(actual.create(createState as never)) : (cs: unknown) => wrap(actual.create(cs as never));
  return { ...actual, create };
});

import type { BaselineInfo } from '../api';
import { toggleHighlight, useMapHighlight } from '../mapHighlight';
import { useAppStore } from '../store';
import { useSettingsStore } from './useSettings';
import { setTreemapColorMode, useTreemapColorMode } from './useTreemapColorMode';

function Probe() {
  return <span>{useTreemapColorMode()}</span>;
}

const currentMode = () => renderToStaticMarkup(<Probe />).replace(/<[^>]*>/g, '');
const baseline = (delta = 100): BaselineInfo => ({ total_delta: delta } as BaselineInfo);

describe('useTreemapColorMode', () => {
  const update = vi.fn(async () => {});

  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.getState().reset();
    useMapHighlight.setState(useMapHighlight.getInitialState(), true);
    useSettingsStore.setState({
      settings: { ...useSettingsStore.getState().settings, map_color_mode: 'category' },
      update,
    });
    setTreemapColorMode('category');
    update.mockClear();
  });

  it('ignores Changes mode when no snapshot comparison is active', () => {
    setTreemapColorMode('diff');
    expect(currentMode()).toBe('category');
    expect(update).not.toHaveBeenCalled();
  });

  it('switches to Changes mode while comparing without changing persisted settings', () => {
    useAppStore.setState({ baseline: baseline() });
    setTreemapColorMode('diff');
    expect(currentMode()).toBe('diff');
    expect(update).not.toHaveBeenCalled();
  });

  it('stays in Changes mode when baseline is updated in place during comparison', () => {
    useAppStore.setState({ baseline: baseline(100) });
    setTreemapColorMode('diff');
    useAppStore.setState({ baseline: baseline(50) });
    expect(currentMode()).toBe('diff');
  });

  it('reverts to the saved mode and clears diff highlights when comparison ends', () => {
    useAppStore.setState({ baseline: baseline() });
    setTreemapColorMode('diff');
    toggleHighlight('diff', 'grown');
    useAppStore.setState({ baseline: null });
    expect(currentMode()).toBe('category');
    expect([...useMapHighlight.getState().diff]).toEqual([]);
  });

  it('leaves Changes mode and persists the newly selected saved mode', () => {
    useAppStore.setState({ baseline: baseline() });
    setTreemapColorMode('diff');
    setTreemapColorMode('age');
    expect(update).toHaveBeenCalledExactlyOnceWith({ map_color_mode: 'age' });
    // Even before settings update resolves, Changes override is cleared.
    expect(currentMode()).toBe('category');
  });
});
