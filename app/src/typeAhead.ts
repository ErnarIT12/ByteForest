/** Finding an item of a list by typing how its name begins. */

/** The pause after which a character begins another name. */
const PAUSE_MS = 700;

export interface Typed {
  text: string;
  /** When its last character was typed. */
  at: number;
}

/** What is typed with `key`, or null when that is no character of a name. */
export function typeKey(before: Typed | null, key: string, now: number): Typed | null {
  const goesOn = before !== null && now - before.at < PAUSE_MS;
  // Other keys have names, such as "Enter". A space in front of a name is a key as well.
  if ([...key].length !== 1 || (key === ' ' && !goesOn)) return null;
  return { text: goesOn ? before.text + key : key, at: now };
}

/** The same letter can be written in more than one way, above all on a Mac. */
const plain = (text: string) => text.normalize('NFC').toLocaleLowerCase();

/**
 * Index of the next of `count` names that begins with `typed`, or -1. One character, also
 * several times in a row, leads from match to match, and more of them stay on a match.
 */
export function findTyped(count: number, nameAt: (index: number) => string | null, current: number, typed: string): number {
  const text = plain(typed);
  const [first] = text;
  const single = [...text].every((char) => char === first);
  const wanted = single ? first : text;
  for (let step = single ? 1 : 0; step <= count; step += 1) {
    const index = (Math.max(current, single ? -1 : 0) + step) % count;
    const name = nameAt(index);
    if (name !== null && plain(name).startsWith(wanted)) return index;
  }
  return -1;
}
