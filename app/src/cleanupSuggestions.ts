/**
 * What could be cleaned up in the shown result, and which groups of it are open. Kept outside
 * the screen, so that a look at an item on the map does not close everything.
 */
import { create } from 'zustand';
import { cleanupSuggestions, type CleanupGroup, type CleanupRule } from './api';
import { messageOf } from './problems';

interface SuggestionsState {
  /** The result that was asked about last, and the state of its tree. */
  scanId: number | null;
  generation: number;
  /** Null until the first answer. Older ones stay until there are newer ones. */
  groups: readonly CleanupGroup[] | null;
  error: string | null;
  open: ReadonlySet<CleanupRule>;

  /** Asks for the suggestions for the result `scanId`, once per `generation` of its tree. */
  load(scanId: number, generation: number): void;
  /** Asks once more after an error. */
  retry(): void;
  /** Opens or closes a group. */
  toggle(rule: CleanupRule): void;
}

export const useSuggestions = create<SuggestionsState>()((set, get) => {
  const ask = async (scanId: number, generation: number) => {
    let answer: Pick<SuggestionsState, 'groups' | 'error'>;
    try {
      answer = { groups: await cleanupSuggestions(scanId), error: null };
    } catch (error) {
      answer = { groups: null, error: messageOf(error) };
    }
    const now = get();
    if (now.scanId === scanId && now.generation === generation) set(answer);
  };

  return {
    scanId: null,
    generation: 0,
    groups: null,
    error: null,
    open: new Set(),

    load: (scanId, generation) => {
      const shown = get();
      if (shown.scanId === scanId && shown.generation === generation) return;
      set({
        scanId,
        generation,
        ...(shown.scanId !== scanId && { groups: null, error: null, open: new Set() }),
      });
      void ask(scanId, generation);
    },

    retry: () => {
      const { scanId, generation } = get();
      if (scanId === null) return;
      set({ error: null });
      void ask(scanId, generation);
    },

    toggle: (rule) => {
      const open = new Set(get().open);
      if (!open.delete(rule)) open.add(rule);
      set({ open });
    },
  };
});
