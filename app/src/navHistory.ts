/**
 * The way the user took through the views and folders, for Back and Forward. It is kept in
 * memory only: the ids of folders mean nothing in another result.
 */
import { create } from 'zustand';
import { locateNode } from './api';
import { useAppStore, type AppStore } from './store';

/** A view and, on the map, the folder that fills it. What was selected there is not part of it. */
export interface Place {
  view: AppStore['resultView'];
  folder: number | null;
}

export type Direction = 'back' | 'forward';

/** Both directions start with the nearest place. */
interface NavHistory extends Record<Direction, readonly Place[]> {
  here: Place;
  /** Goes one place in `direction`. Folders that are gone by now are left out. */
  step(direction: Direction): Promise<void>;
}

/** Places that Back can reach. */
export const MAX_STEPS = 50;

/** Counts the moves, so that an answer to an earlier one is not mistaken for the current one. */
let move = 0;

const placeOf = ({ resultView, focusId }: AppStore): Place => ({
  view: resultView,
  folder: resultView === 'map' ? focusId : null,
});

const same = (a: Place, b: Place) => a.view === b.view && a.folder === b.folder;

/** What follows `here` among `places`, without steps that would lead to the same place again. */
const after = (here: Place, places: readonly Place[]) =>
  places.filter((place, i) => !same(place, places[i - 1] ?? here));

/** Shows `place`; false if its folder is gone. */
async function show({ view, folder }: Place): Promise<boolean> {
  const { resultScanId, focusId } = useAppStore.getState();
  if (folder === null || folder === focusId || resultScanId === null) {
    useAppStore.setState({ resultView: view });
    return true;
  }
  const mine = move;
  try {
    const steps = await locateNode(resultScanId, folder);
    if (mine === move) useAppStore.getState().showFolder(resultScanId, steps);
    return true;
  } catch {
    return false;
  }
}

export const useNavHistory = create<NavHistory>()((set, get) => ({
  back: [],
  here: placeOf(useAppStore.getState()),
  forward: [],

  step: async (direction) => {
    const other = direction === 'back' ? 'forward' : 'back';
    const { here: left, [direction]: ahead, [other]: behind } = get();
    if (ahead.length === 0) return;
    const mine = (move += 1);
    for (const [i, place] of ahead.entries()) {
      // Two visits to one folder, with nothing left of what was in between.
      if (same(place, left)) continue;
      set({ here: place, [direction]: ahead.slice(i + 1), [other]: [left, ...behind] });
      if (await show(place)) return;
      if (mine !== move) return;
    }
    set({ here: left, [direction]: [], [other]: behind });
    // Left before it was shown, by pressing twice in a row, and gone as well.
    if (!(await show(left)) && mine === move) await get().step(other);
  },
}));

/** Follows the user from now on; returns a function that stops it. */
export function trackPlaces(): () => void {
  useNavHistory.setState({ here: placeOf(useAppStore.getState()) });
  return useAppStore.subscribe((now, before) => {
    const place = placeOf(now);
    const { back, here, forward } = useNavHistory.getState();
    if (now.resultScanId !== before.resultScanId) {
      move += 1;
      const views = (places: readonly Place[]) =>
        after(place, places.filter(({ view }) => view !== 'map'));
      useNavHistory.setState({
        back: views([here, ...back]),
        here: place,
        forward: place.view === here.view ? views(forward) : [],
      });
      return;
    }
    if (same(place, placeOf(before)) || same(place, here)) return;
    move += 1;
    // The folder on the map was removed, and the one it was in took its place.
    const replaced = now.invalidation !== before.invalidation;
    useNavHistory.setState(
      replaced
        ? { back: after(place, back), here: place }
        : { back: [here, ...back].slice(0, MAX_STEPS), here: place, forward: [] },
    );
  });
}
