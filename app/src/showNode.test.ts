import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./api', async (importOriginal) => ({ ...(await importOriginal<object>()), locateNode: vi.fn() }));

import { locateNode, type LocationStep, type NodeView } from './api';
import { TREE_ID, openFolder, showNode } from './showNode';
import { useAppStore } from './store';

const app = () => useAppStore.getState();
const steps: LocationStep[] = [
  { id: 0, name: 'C:', position: 0 },
  { id: 4, name: 'Downloads', position: 2 },
  { id: 9, name: 'old.iso', position: 0 },
];
const tree = { focus: vi.fn() };

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (frame: () => void) => frame());
  vi.stubGlobal('document', { getElementById: (id: string) => (id === TREE_ID ? tree : null) });
  tree.focus.mockReset();
  app().reset();
  useAppStore.setState({ root: { id: 0 } as NodeView, rootId: 0, resultScanId: 1, resultView: 'files' });
  vi.mocked(locateNode).mockReset().mockResolvedValue(steps);
});
afterEach(() => vi.unstubAllGlobals());

describe('showNode', () => {
  it('selects the item in its folder, brings the tree on screen and goes on there', async () => {
    await showNode(1, 9);
    expect(locateNode).toHaveBeenCalledExactlyOnceWith(1, 9);
    expect([app().resultView, app().selectedId, app().focusId]).toEqual(['map', 9, 4]);
    expect(app().reveal).toMatchObject({ path: [0, 4, 9], showTree: true });
    expect(tree.focus).toHaveBeenCalledOnce();
  });

  it('changes nothing when there is another result by the time of the answer', async () => {
    vi.mocked(locateNode).mockImplementation(async () => {
      useAppStore.setState({ resultScanId: 2 });
      return steps;
    });
    await showNode(1, 9);
    expect([app().resultView, app().selectedId]).toEqual(['files', null]);
    expect(tree.focus).not.toHaveBeenCalled();
  });

  it('leaves it to the caller to say that the item is gone', async () => {
    vi.mocked(locateNode).mockRejectedValue('unknown node');
    await expect(showNode(1, 9)).rejects.toBe('unknown node');
    expect(app().resultView).toBe('files');
  });
});

describe('openFolder', () => {
  beforeEach(() => vi.mocked(locateNode).mockResolvedValue(steps.slice(0, 2)));

  it('opens the folder on the map, also from a list that has the place of the map', async () => {
    await openFolder(1, 4);
    expect(locateNode).toHaveBeenCalledExactlyOnceWith(1, 4);
    expect([app().resultView, app().focusId, app().selectedId]).toEqual(['map', 4, null]);
    expect(app().focusPath.map((crumb) => crumb.id)).toEqual([0, 4]);
    expect(app().reveal).toMatchObject({ path: [0, 4], positions: [0, 2] });
    // The row with the keyboard went away with the list.
    expect(tree.focus).toHaveBeenCalledOnce();
  });

  it('leaves the keyboard where it is on the map', async () => {
    useAppStore.setState({ resultView: 'map' });
    await openFolder(1, 4);
    expect(app().focusId).toBe(4);
    expect(tree.focus).not.toHaveBeenCalled();
  });

  it('changes nothing when there is another result by the time of the answer', async () => {
    vi.mocked(locateNode).mockImplementation(async () => {
      useAppStore.setState({ resultScanId: 2 });
      return steps.slice(0, 2);
    });
    await openFolder(1, 4);
    expect([app().resultView, app().focusId]).toEqual(['files', null]);
    expect(tree.focus).not.toHaveBeenCalled();
  });
});
