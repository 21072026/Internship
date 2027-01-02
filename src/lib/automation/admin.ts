// The server half of /admin/automations (#1704): what the routes read and
// check, in one place. Server-only (Prisma). The vocabulary and the write-time
// gate are ./rule.ts; the dry run is ./simulate.ts.

import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { resolvePipelineStages } from '@/lib/pipelineStages';
import { outcomeForStage } from '@/lib/outcomeComms';
import { readTranslations } from '@/lib/goalTemplates';
import { parseRequirementLabels } from '@/lib/documentRequirements';
import type { Locale } from '@/i18n/config';
import { MAX_RULES_PER_ORG, parseRuleInput, readStoredRule, type RuleInputResult } from './rule';
import { automationRefs, goneRefs, refKey, type AutomationParts } from '@/lib/ruleReferences';
import { SIMULATE_DEFAULT_LIMIT, SIMULATE_MAX_LIMIT, simulateRule, type HistoryMove, type SimulationResult } from './simulate';

export interface StageOption {
  key: string;
  label: string;
  isOutcome: boolean;
}

/** The org's own stages (custom ones included), labelled in `locale`, with the outcome flag. */
export async function stageOptions(orgId: string, locale: Locale = 'en'): Promise<StageOption[]> {
  const stages = await resolvePipelineStages(orgId, locale);
  return stages.map((s) => ({ key: s.key, label: s.label || s.key, isOutcome: outcomeForStage(s.key, { isOffPath: s.isOffPath }) !== null }));
}

/** The org-owned rows an action may name, for the editor's pickers. */
export async function referenceOptions(orgId: string, locale: Locale) {
  const [tags, requirements, templates] = await Promise.all([
    prisma.tag.findMany({ where: { orgId }, select: { id: true, name: true }, orderBy: { name: 'asc' }, take: 200 }),
    prisma.documentRequirement.findMany({ where: { orgId, active: true }, select: { id: true, key: true, labels: true }, orderBy: [{ order: 'asc' }, { key: 'asc' }] }),
    prisma.projectTaskTemplate.findMany({
      where: { orgId, projectId: null, archivedAt: null },
      select: { id: true, title: true, translations: true },
      orderBy: [{ useCount: 'desc' }, { createdAt: 'asc' }],
      take: 200,
    }),
  ]);
  return {
    tags: tags.map((t) => ({ id: t.id, label: t.name })),
    documentRequirements: requirements.map((r) => ({ id: r.id, label: parseRequirementLabels(r.labels)?.[locale] ?? r.key })),
    goalTemplates: templates.map((t) => ({ id: t.id, label: readTranslations(t.translations)[locale] ?? t.title })),
  };
}

/** The ids a rule's conditions and steps name that are not this org's (or no longer exist). */
export async function foreignReferences(orgId: string, rule: AutomationParts): Promise<string[]> {
  return [...(await goneRefs(orgId, automationRefs(rule)))];
}

/** The rules that name a deleted tag, document, template or stage: that step fails, or the rule never matches (#4842). */
export async function brokenRuleIds(orgId: string, rules: readonly (AutomationParts & { id: string; stageKey: string })[], stages: readonly StageOption[]): Promise<Set<string>> {
  const gone = await goneRefs(orgId, rules.flatMap(automationRefs));
  const keys = new Set(stages.map((s) => s.key));
  return new Set(rules.filter((r) => !keys.has(r.stageKey) || automationRefs(r).some((x) => gone.has(refKey(x)))).map((r) => r.id));
}

/** What a run ends as when a step of it did not work. */
export const FAILED_RUN = ['FAILED', 'PARTIAL'] as const;

/**
 * The rules whose last run did not work, and when that was. A later good run
 * clears it, and so does the dry run a corrected rule needs before it may go on.
 */
export async function failingRules(orgId: string, rules: readonly { id: string; lastSimulatedAt: string | null }[]): Promise<Map<string, string>> {
  if (rules.length === 0) return new Map();
  const last = await prisma.automationRun.groupBy({
    by: ['ruleId', 'status'],
    where: { orgId, ruleId: { in: rules.map((r) => r.id) }, status: { in: ['SUCCESS', ...FAILED_RUN] } },
    _max: { createdAt: true },
  });
  const newest = (ruleId: string, bad: boolean) =>
    Math.max(0, ...last.filter((l) => l.ruleId === ruleId && (l.status !== 'SUCCESS') === bad).map((l) => l._max.createdAt?.getTime() ?? 0));
  return new Map(rules.flatMap((r) => {
    const failed = newest(r.id, true);
    const settled = Math.max(newest(r.id, false), r.lastSimulatedAt ? Date.parse(r.lastSimulatedAt) : 0);
    return failed > settled ? [[r.id, new Date(failed).toISOString()] as const] : [];
  }));
}

/** The org's rules as the list shows them: what they name that is gone, and a last run that did not work. */
export async function listRules(orgId: string, stages: readonly StageOption[]) {
  const rows = await prisma.automationRule.findMany({ where: { orgId }, select: ruleSelect, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] });
  const rules = rows.map(serializeRule);
  const [broken, failing] = await Promise.all([brokenRuleIds(orgId, rules, stages), failingRules(orgId, rules)]);
  return rules.map((r) => ({ ...r, missing: broken.has(r.id), failedAt: failing.get(r.id) ?? null }));
}

/** Rules that are switched on and do not do their job. The dashboard's number. */
export async function rulesInTrouble(orgId: string): Promise<number> {
  if ((await prisma.automationRule.count({ where: { orgId, enabled: true } })) === 0) return 0;
  return (await listRules(orgId, await stageOptions(orgId))).filter((r) => r.enabled && (!r.valid || r.missing || r.failedAt)).length;
}

export type ValidatedRule = RuleInputResult | { ok: false; code: 'unknown_stage' | 'foreign_reference'; issues: string[] };

/** parseRuleInput() + the org checks: the stage is one of the org's, every named row is the org's. */
export async function validateRuleForOrg(orgId: string, input: unknown): Promise<ValidatedRule> {
  const stages = await stageOptions(orgId);
  const outcome = new Set(stages.filter((s) => s.isOutcome).map((s) => s.key));
  const parsed = parseRuleInput(input, (k) => outcome.has(k));
  if (!parsed.ok) return parsed;
  const keys = new Set(stages.map((s) => s.key));
  if (!keys.has(parsed.rule.stageKey)) return { ok: false, code: 'unknown_stage', issues: [`stageKey: ${parsed.rule.stageKey}`] };
  for (const c of parsed.rule.conditions) {
    if ((c.field === 'fromStage' || c.field === 'toStage') && c.value.some((k) => !keys.has(k))) {
      return { ok: false, code: 'unknown_stage', issues: [`conditions.${c.field}`] };
    }
  }
  const foreign = await foreignReferences(orgId, parsed.rule);
  if (foreign.length > 0) return { ok: false, code: 'foreign_reference', issues: foreign };
  return parsed;
}

export async function ruleCount(orgId: string): Promise<number> {
  return prisma.automationRule.count({ where: { orgId } });
}
export { MAX_RULES_PER_ORG };

export const ruleSelect = {
  id: true,
  name: true,
  trigger: true,
  stageKey: true,
  conditions: true,
  actions: true,
  delayMinutes: true,
  enabled: true,
  position: true,
  lastSimulatedAt: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.AutomationRuleSelect;

/** A stored rule as JSON. `valid: false` when its JSON no longer parses (the run would be FAILED). */
export function serializeRule(row: Prisma.AutomationRuleGetPayload<{ select: typeof ruleSelect }>) {
  const stored = readStoredRule(row);
  return {
    id: row.id,
    name: row.name,
    trigger: row.trigger,
    stageKey: row.stageKey,
    conditions: stored?.conditions ?? [],
    actions: stored?.actions ?? [],
    valid: stored !== null,
    delayMinutes: row.delayMinutes,
    enabled: row.enabled,
    position: row.position,
    lastSimulatedAt: row.lastSimulatedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** One of this org's rules, or null (another org's id reads as missing). */
export function findOrgRule(orgId: string, id: string) {
  return prisma.automationRule.findFirst({ where: { id, orgId }, select: ruleSelect });
}

/**
 * The dry run (#1704): the org's last `limit` real stage moves, judged by the
 * rule's own trigger and conditions. Reads only; the one write is the caller's
 * `lastSimulatedAt` stamp. Never imports an action handler (see simulate.ts).
 */
export async function simulateOrgRule(
  orgId: string,
  rule: Parameters<typeof simulateRule>[0],
  limit: number = SIMULATE_DEFAULT_LIMIT,
): Promise<SimulationResult> {
  const take = Math.min(Math.max(1, Math.floor(limit)), SIMULATE_MAX_LIMIT);
  const rows = await prisma.statusChange.findMany({
    where: { relation: { orgId } },
    orderBy: { createdAt: 'desc' },
    take,
    select: {
      id: true,
      relationId: true,
      fromStatus: true,
      toStatus: true,
      createdAt: true,
      relation: { select: { kind: true, companyId: true, startDate: true, menteeId: true, mentee: { select: { fullName: true, tags: { select: { tagId: true } } } } } },
    },
  });
  const relationIds = [...new Set(rows.map((r) => r.relationId))];
  const timeline = relationIds.length
    ? await prisma.statusChange.findMany({
        where: { relationId: { in: relationIds } },
        select: { relationId: true, toStatus: true, createdAt: true },
      })
    : [];
  const entries = new Map<string, { stage: string; at: Date }[]>();
  for (const t of timeline) {
    const list = entries.get(t.relationId) ?? [];
    list.push({ stage: t.toStatus, at: t.createdAt });
    entries.set(t.relationId, list);
  }
  const history: HistoryMove[] = rows.map((r) => ({
    id: r.id,
    relationId: r.relationId,
    from: r.fromStatus,
    to: r.toStatus,
    at: r.createdAt,
    kind: r.relation.kind,
    hasCompany: Boolean(r.relation.companyId),
    relationStart: r.relation.startDate,
    tagIds: r.relation.mentee?.tags.map((x) => x.tagId) ?? [],
    menteeId: r.relation.menteeId,
    menteeName: r.relation.mentee?.fullName ?? '',
  }));
  const outcome = new Set((await stageOptions(orgId)).filter((s) => s.isOutcome).map((s) => s.key));
  return simulateRule(rule, history, entries, (k) => outcome.has(k));
}
