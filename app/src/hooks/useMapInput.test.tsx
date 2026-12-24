import type { KeyboardEvent, MouseEvent, WheelEvent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useDiscardPile } from '../discardPile';
import { useFileActions } from '../fileActions';
import { MIDDLE, NOTHING, type MapShape } from '../mapShape';
import { useAppStore } from '../store';
import { useMapInput } from './useMapInput';

const crumb = (id: number) => ({ id, name: `n${id}` });
const items = [
  { id: 11, is_dir: true, way: [11] },
  { id: 12, is_dir: false, way: [12] },
  { id: 13, is_dir: false, way: [11, 20, 13] },
  { id: 15, is_dir: false, way: [14, 15] },
];

/** Folder 10 with folders 11 and 14 and file 12; file 13 lies in a folder of 11, file 15 in 14. `x` is the index. */
const shape: MapShape = {
  rootId: 10,
  at: (x) => x,
  item: (i) => items[i] ?? null,
  way: (i, focusPath) => [...focusPath, ...items[i].way.map(crumb)],
  next: (i, key) => (i === NOTHING ? 0 : key === 'ArrowRight' ? i + 1 : NOTHING),
  middle: (i) => ({ x: 10 * i, y: 5 }),
};

const revealNode = vi.fn();
const setFocus = vi.fn();
const goUp = vi.fn();
const add = vi.fn();
const requestTrash = vi.fn();
const openMenu = vi.fn();

function inputOf(selected = NOTHING, drawn: MapShape | null = shape) {
  let input!: ReturnType<typeof useMapInput>;
  function Probe() {
    input = useMapInput(drawn, selected);
    return null;
  }
  renderToStaticMarkup(<Probe />);
  const map = { getBoundingClientRect: () => ({ left: 100, top: 50, width: 400, height: 300 }) };
  const event = (over: object) => {
    const preventDefault = vi.fn();
    return { currentTarget: map, target: map, preventDefault, ...over };
  };
  /** Something done with the pointer over item `i`. */
  const over = (i: number, more: object = {}) =>
    event({ clientX: 100 + i, clientY: 60, detail: 1, deltaX: 0, ...more }) as unknown as MouseEvent<HTMLElement> & WheelEvent<HTMLElement>;
  return {
    ...input.props,
    over,
    /** Whether the map took the key. */
    press: (key: string, more: object = {}) => {
      const e = event({ key, ...more });
      input.props.onKeyDown(e as unknown as KeyboardEvent<HTMLElement>);
      return e.preventDefault.mock.calls.length > 0;
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({
    ...useAppStore.getInitialState(), revealNode, setFocus, goUp, resultScanId: 7, focusPath: [crumb(1), crumb(10)],
  });
  useDiscardPile.setState({ add });
  useFileActions.setState({ requestTrash, openMenu });
});

describe('the pointer on a map', () => {
  it('selects with a click and opens a folder with a double click', () => {
    const { onClick, over } = inputOf();
    onClick(over(2));
    expect(revealNode).toHaveBeenCalledWith([1, 10, 11, 20, 13]);
    onClick(over(0, { detail: 2 }));
    expect(setFocus).toHaveBeenCalledWith(11, [1, 10, 11].map(crumb));
  });

  it('goes up from the middle of the sunburst and by the wheel, once for a turn', () => {
    const { onClick, onWheel, over } = inputOf();
    onClick(over(MIDDLE));
    expect(goUp).toHaveBeenCalledTimes(1);
    onWheel(over(0, { deltaY: 120 }));
    onWheel(over(0, { deltaY: 120 }));
    // Turning back within the same moment is no new turn either.
    onWheel(over(0, { deltaY: -120 }));
    expect(goUp).toHaveBeenCalledTimes(2);
    expect(setFocus).not.toHaveBeenCalled();
  });

  it('takes the first turn of the wheel however early it comes', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(5);
    const { onWheel, over } = inputOf();
    onWheel(over(0, { deltaY: 120 }));
    now.mockRestore();
    expect(goUp).toHaveBeenCalledOnce();
  });

  it('is not moved by a swipe to the side, but by one up or down that is not quite straight', () => {
    const swipe = (...moves: [number, number][]) => {
      const { onWheel, over } = inputOf();
      for (const [deltaX, deltaY] of moves) onWheel(over(0, { deltaX, deltaY }));
      return goUp.mock.calls.length + setFocus.mock.calls.length;
    };
    expect(swipe([12, 3], [40, -6], [25, 2])).toBe(0);
    expect(swipe([0, 1], [30, 1], [40, 0])).toBe(0);
    expect(swipe([1, 0], [1, 2], [2, 30], [0, 25])).toBe(1);
    expect(goUp).toHaveBeenCalledOnce();
  });

  it('comes one folder closer to what the wheel is turned over', () => {
    for (const i of [0, 2]) {
      setFocus.mockClear();
      const { onWheel, over } = inputOf();
      onWheel(over(i, { deltaY: -120 }));
      onWheel(over(i, { deltaY: -120 }));
      expect(setFocus.mock.calls).toEqual([[11, [1, 10, 11].map(crumb)]]);
    }
    expect(revealNode).not.toHaveBeenCalled();
  });

  it('has nothing to come closer to over a file of the open folder, the middle or the background', () => {
    for (const i of [1, MIDDLE, NOTHING]) {
      const { onWheel, over } = inputOf();
      onWheel(over(i, { deltaY: -120 }));
    }
    const { onWheel, over } = inputOf();
    onWheel(over(0, { deltaX: 40, deltaY: 0 }));
    expect(setFocus).not.toHaveBeenCalled();
    expect(goUp).not.toHaveBeenCalled();
  });

  it('comes one folder closer with a double click on a file, which stays selected', () => {
    const { onClick, over } = inputOf(2);
    onClick(over(2, { detail: 2 }));
    expect(setFocus).toHaveBeenCalledWith(11, [1, 10, 11].map(crumb));
    expect(revealNode).toHaveBeenCalledWith([1, 10, 11, 20, 13]);
    expect(revealNode.mock.invocationCallOrder[0]).toBeGreaterThan(setFocus.mock.invocationCallOrder[0]);
  });

  it('does not go back for what is selected in another folder', () => {
    const { onWheel, over } = inputOf(3);
    onWheel(over(2, { deltaY: -120 }));
    expect(setFocus).toHaveBeenCalledWith(11, [1, 10, 11].map(crumb));
    expect(revealNode).not.toHaveBeenCalled();
  });

  it('opens the menu of what was clicked with the right button', () => {
    const { onContextMenu, over } = inputOf();
    onContextMenu(over(1));
    expect(revealNode).toHaveBeenCalledWith([1, 10, 12]);
    expect(openMenu).toHaveBeenCalledWith(7, 12, 101, 60);
    openMenu.mockClear();
    onContextMenu(over(NOTHING));
    expect(openMenu).not.toHaveBeenCalled();
  });

  it('leaves the last map alone while the next one loads', () => {
    useAppStore.setState({ focusPath: [crumb(1), crumb(99)] });
    const { onClick, over } = inputOf();
    onClick(over(1));
    onClick(over(0, { detail: 2 }));
    expect(revealNode).not.toHaveBeenCalled();
    expect(setFocus).not.toHaveBeenCalled();
  });
});

describe('the keys on a map', () => {
  it('moves the selection, starts at the largest item, opens a folder and goes up', () => {
    inputOf().press('ArrowRight');
    expect(revealNode).toHaveBeenLastCalledWith([1, 10, 11]);
    const at = inputOf(0);
    expect(at.press('ArrowRight')).toBe(true);
    expect(revealNode).toHaveBeenLastCalledWith([1, 10, 12]);
    at.press('Enter');
    expect(setFocus).toHaveBeenCalledWith(11, [1, 10, 11].map(crumb));
    at.press('Escape');
    expect(goUp).toHaveBeenCalledTimes(1);
    // A file cannot be opened.
    inputOf(1).press('Enter');
    expect(setFocus).toHaveBeenCalledTimes(1);
  });

  it('puts the selected item on the list, or asks before it is moved', () => {
    const { press } = inputOf(1);
    press('Delete');
    expect(add).toHaveBeenCalledWith([12]);
    press('Delete', { repeat: true, shiftKey: true });
    expect(requestTrash).not.toHaveBeenCalled();
    press('Delete', { shiftKey: true });
    expect(requestTrash).toHaveBeenCalledWith(7, 12);
    // Nothing is selected on this map.
    expect(inputOf().press('Delete')).toBe(false);
    expect(add).toHaveBeenCalledTimes(1);
  });

  it('opens the menu at the selected item', () => {
    inputOf(1).press('F10', { shiftKey: true });
    expect(openMenu).toHaveBeenCalledWith(7, 12, 110, 55);
  });

  it('leaves other keys and shortcuts to the app', () => {
    const { press } = inputOf(0);
    for (const [key, more] of [['Backspace', {}], ['ArrowLeft', { altKey: true }], ['a', {}], ['Enter', { ctrlKey: true }]] as const) {
      expect(press(key, more), key).toBe(false);
    }
    expect(revealNode).not.toHaveBeenCalled();
  });

  it('leaves the keys to a button on the map while that has the focus', () => {
    const { press } = inputOf(0);
    expect(press('Enter', { target: {} })).toBe(false);
    expect(press('Delete', { target: {} })).toBe(false);
    expect(setFocus).not.toHaveBeenCalled();
    expect(add).not.toHaveBeenCalled();
  });

  it('still leads up when the map could not be drawn', () => {
    const { press } = inputOf(NOTHING, null);
    press('Escape');
    expect(goUp).toHaveBeenCalledTimes(1);
    press('ArrowLeft');
    press('Enter');
    expect(revealNode).not.toHaveBeenCalled();
  });
});
