/**
 * The app-facing side of the starter skill vocabulary (#1816).
 *
 * `skillSeed.ts` is the data and is dependency-free so a plain Node script can
 * load it (see its header). This file is the two-line wrapper that binds it to
 * the ONE fold this codebase has — `skillKey()` from `src/lib/skills.ts`, the
 * same Turkish-aware fold that decides whether two free-text skills are
 * duplicates — and exposes the lookups a caller actually wants.
 *
 * The index is built once per process: it is ~100 entries and a few hundred
 * tokens, derived from a module-level constant, so there is nothing to
 * invalidate.
 *
 * SCOPE. Nothing reads this yet, on purpose. Rewiring the skill filters and the
 * matcher onto the vocabulary is #1819/#1820, and the `Skill`/`UserSkill` rows
 * are #1815. This module exists so those can be written against a stable,
 * validated vocabulary instead of inventing one on the way past.
 */

import type { Locale } from '@/i18n/config';
import { skillKey } from '@/lib/skills';
import {
  SKILL_SEED,
  buildSkillIndex,
  resolveSeedEntry,
  skillSeedLabel,
} from '@/lib/skillSeed';
import type { SkillEntry, SkillIndex } from '@/lib/skillSeed';

export type { SkillEntry, SkillCategory, SkillCategoryMeta } from '@/lib/skillSeed';
export { SKILL_SEED } from '@/lib/skillSeed';

/** The starter vocabulary, indexed by key, by lookup token and by adjacency. */
export const SKILL_INDEX: SkillIndex = buildSkillIndex(skillKey, SKILL_SEED);

/** The vocabulary entry behind anything a user typed, or `null` if it is free text. */
export function resolveSkill(raw: string): SkillEntry | null {
  return resolveSeedEntry(SKILL_INDEX, raw);
}

/** The label to show for an entry in the reader's locale. */
export function skillLabel(entry: SkillEntry, locale: Locale): string {
  return skillSeedLabel(entry, locale);
}
