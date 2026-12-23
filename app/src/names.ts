/** How file names and paths are written on screen. */

/** Draws nothing, but turns the text around it, breaks it or hides in it. */
const CONTROLS = /[\p{Cc}\p{Zl}\p{Zp}\u200b\u202a-\u202e\u2060\u2066-\u2069\ufeff]/gu;

/**
 * `name` with its invisible controls spelled out, so that it cannot pass for another one:
 * `"photo\u202Egnp.exe" → "photo[U+202E]gnp.exe"`.
 */
export function spellControls(name: string): string {
  return name.replace(CONTROLS, (char) =>
    `[U+${char.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}]`);
}

/** What parts the names in `path`. Below a root like "/" a backslash is an ordinary character. */
export const separatorIn = (path: string): string => (path.startsWith('/') ? '/' : '\\');

/**
 * `path` in three parts: its name, the folder it is in, and what comes before them:
 * `"/home/me/app/target" → { head: "/home/me/", parent: "app/", name: "target" }`.
 */
export function splitPath(path: string): { head: string; parent: string; name: string } {
  const separator = separatorIn(path);
  const name = path.lastIndexOf(separator) + 1;
  const parent = name > 1 ? path.lastIndexOf(separator, name - 2) + 1 : 0;
  // A lone root in front is no beginning worth a part of its own.
  const cut = parent > 1 ? parent : 0;
  return { head: path.slice(0, cut), parent: path.slice(cut, name), name: path.slice(name) };
}

/** The folder that `path` is in: `"/home/me/a.txt" → "/home/me"` and `"C:\\a.txt" → "C:\\"`. */
export function folderOf(path: string): string {
  const { head, parent } = splitPath(path);
  const folder = head + parent;
  return /^(?:[A-Za-z]:\\|\/)$/.test(folder) ? folder : folder.slice(0, -1);
}

/**
 * The end of `path` with as many whole folders as fit into `max` characters; "…" stands for
 * the rest: `"/home/me/app/target" → "…/app/target"`. The name itself is never cut.
 */
export function shortenPath(path: string, max: number): string {
  if (path.length <= max) return path;
  const separator = separatorIn(path);
  const last = path.lastIndexOf(separator);
  if (last < 0) return path;
  let from = path.indexOf(separator);
  while (from < last && path.length - from >= max) from = path.indexOf(separator, from + 1);
  return `…${path.slice(from)}`;
}
