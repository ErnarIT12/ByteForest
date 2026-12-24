/** How file names and paths are written on screen. */

/** Draws nothing, but turns the text around it, breaks it or hides in it. */
const CONTROLS = /[\p{Cc}\p{Zl}\p{Zp}\u200b\u202a-\u202e\u2060\u2066-\u2069\ufeff]/gu;

/**
 * `text` for comparing it with a name. The same letter can be written in more than one way, above
 * all on a Mac: "й" as one character or as "и" with a breve. What is lower case does not depend on
 * the language of the system: in Turkish, "Image" would not begin with an "i".
 */
export const plain = (text: string) => text.normalize('NFC').toLowerCase();

/**
 * `name` with its invisible controls spelled out, so that it cannot pass for another one:
 * `"photo\u202Egnp.exe" → "photo[U+202E]gnp.exe"`.
 */
export function spellControls(name: string): string {
  return name.replace(CONTROLS, (char) =>
    `[U+${char.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}]`);
}

/**
 * `name` for the middle of a sentence. The beginning and the end, with the kind of the file, are
 * enough to know a long one by.
 */
export function shortName(name: string): string {
  const signs = [...spellControls(name)];
  return signs.length <= 40 ? signs.join('') : `${signs.slice(0, 24).join('')}…${signs.slice(-15).join('')}`;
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

/** The path of the last of `names`; the first one is the path of the scanned location. */
export function joinPath([root, ...names]: readonly string[]): string {
  const separator = separatorIn(root);
  return names.length === 0 || root.endsWith(separator) ? root + names.join(separator)
    : [root, ...names].join(separator);
}

/** How long the beginning is that all `paths` have in common, in whole folders. */
export function sharedFolders(paths: readonly string[]): number {
  if (paths.length === 0) return 0;
  const separator = separatorIn(paths[0]);
  let end = paths[0].lastIndexOf(separator) + 1;
  for (const path of paths) {
    while (end > 0 && !path.startsWith(paths[0].slice(0, end))) end = paths[0].lastIndexOf(separator, end - 2) + 1;
    // What is shared may be all of a path but its name.
    end = Math.min(end, path.lastIndexOf(separator) + 1);
  }
  return end;
}

/** The folder that `path` is in: `"/home/me/a.txt" → "/home/me"` and `"C:\\a.txt" → "C:\\"`. */
export function folderOf(path: string): string {
  const { head, parent } = splitPath(path);
  const folder = head + parent;
  return /^(?:[A-Za-z]:\\|\/)$/.test(folder) ? folder : folder.slice(0, -1);
}
