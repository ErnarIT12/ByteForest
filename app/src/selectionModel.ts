/** Pure helpers for lists whose rows can be selected for cleanup. */
import { separatorIn } from './names';

/** The one of `folders` that `path` lies in, or null. */
export function folderAbove(path: string, folders: ReadonlySet<string>): string | null {
  if (folders.size === 0) return null;
  const separator = separatorIn(path);
  let end = path.lastIndexOf(separator);
  while (end > 0) {
    const folder = path.slice(0, end);
    if (folders.has(folder)) return folder;
    end = path.lastIndexOf(separator, end - 1);
  }
  return null;
}

/** How much of a list is selected. */
export interface Picked {
  total: number;
  /** Items that go: selected themselves or inside a selected folder. */
  selected: number;
  /** Those among them that go because of the folder they are in. */
  within: number;
}

/**
 * What of the list `all` goes with the queued ids and folders. `items` are those of the list
 * whose path is known.
 */
export function pickedIn(
  all: readonly number[],
  items: readonly { id: number; path: string }[],
  queued: ReadonlySet<number>,
  folders: ReadonlySet<string>,
): Picked {
  const inside = new Set(
    items.filter((item) => folderAbove(item.path, folders) !== null).map((item) => item.id),
  );
  return {
    total: all.length,
    selected: all.filter((id) => queued.has(id) || inside.has(id)).length,
    within: inside.size,
  };
}

/**
 * The rows that one click with Shift changes: those from the row ticked last, `from`, to the
 * row `id` in the order `ids`, or `id` alone when `from` is not in the list.
 */
export function rangeTo(ids: readonly number[], from: number | null, id: number): readonly number[] {
  const start = from === null ? -1 : ids.indexOf(from);
  const end = ids.indexOf(id);
  if (start < 0 || end < 0) return [id];
  return ids.slice(Math.min(start, end), Math.max(start, end) + 1);
}
