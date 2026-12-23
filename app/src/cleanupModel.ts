/** Pure helpers behind the suggestions on the Cleanup screen. */
import type { CleanupGroup, CleanupLevel, CleanupRule } from './api';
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

/** The items of `group` that can be selected: all that are known, or the listed ones. */
export const idsOf = (group: CleanupGroup): readonly number[] =>
  group.ids.length > 0 ? group.ids : group.items.map((item) => item.id);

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
