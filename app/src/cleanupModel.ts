/** Pure helpers behind the suggestions on the Cleanup screen. */
import type { CleanupGroup, CleanupLevel, CleanupRule } from './api';
import { separatorIn } from './names';
import { strings } from './strings';

/** All groups that need the same amount of thought. */
export interface CleanupSection {
  level: CleanupLevel;
  bytes: number;
  groups: CleanupGroup[];
}

const LEVELS: readonly CleanupLevel[] = ['safe', 'review', 'manual'];

/** `groups` by level, what is safe first, and in every level the largest one first. */
export function sectionsOf(groups: readonly CleanupGroup[]): CleanupSection[] {
  return LEVELS.map((level) => {
    const own = groups.filter((group) => group.level === level).sort((a, b) => b.bytes - a.bytes);
    return { level, bytes: own.reduce((sum, group) => sum + group.bytes, 0), groups: own };
  }).filter((section) => section.groups.length > 0);
}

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

/** The items of `group` that can be selected: all that are known, or the listed ones. */
export const idsOf = (group: CleanupGroup): readonly number[] =>
  group.ids.length > 0 ? group.ids : group.items.map((item) => item.id);

/** How much of a group is selected. */
export interface Picked {
  total: number;
  /** Items that go: selected themselves or inside a selected folder. */
  selected: number;
  /** Those among them that go because of the folder they are in. */
  within: number;
}

/** What of `group` goes with the queued `ids` and the queued `folders`. */
export function pickedIn(
  group: CleanupGroup,
  ids: ReadonlySet<number>,
  folders: ReadonlySet<string>,
): Picked {
  const inside = new Set(
    group.items.filter((item) => folderAbove(item.path, folders) !== null).map((item) => item.id),
  );
  const all = idsOf(group);
  return {
    total: all.length,
    selected: all.filter((id) => ids.has(id) || inside.has(id)).length,
    within: inside.size,
  };
}

/** What a rule stands for, in words. */
export interface RuleText {
  title: string;
  /** Why it is there and what happens without it. */
  text: string;
  /** What frees the space of something that is not to be moved by hand. */
  how?: string;
}

/** The words for `rule` on this system. */
export function ruleText(rule: CleanupRule, isMac: boolean): RuleText {
  const onMac: Partial<Record<CleanupRule, RuleText>> = strings.cleanupRulesMac;
  return (isMac && onMac[rule]) || strings.cleanupRules[rule];
}
