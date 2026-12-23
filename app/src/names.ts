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

/**
 * The end of `path` with as many whole folders as fit into `max` characters; "…" stands for
 * the rest: `"/home/me/app/target" → "…/app/target"`. The name itself is never cut.
 */
export function shortenPath(path: string, max: number): string {
  if (path.length <= max) return path;
  // Below a root like "/" a backslash is an ordinary character.
  const separator = path.startsWith('/') ? '/' : '\\';
  const last = path.lastIndexOf(separator);
  if (last < 0) return path;
  let from = path.indexOf(separator);
  while (from < last && path.length - from >= max) from = path.indexOf(separator, from + 1);
  return `…${path.slice(from)}`;
}
