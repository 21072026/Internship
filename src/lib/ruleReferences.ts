// What a stored rule names by id (#4842). Server-only.
//
// An automation step names a tag, a document requirement or a goal template, and
// a condition of it names a tag; a
// nudge segment names tags and cohorts. The ids sit in the rule's JSON, so no
// foreign key guards them: deleting the tag leaves the rule behind. For most
// rules that only means "matches nobody", but "does not have tag X" matches
// EVERYBODY once X is gone. So a nudge that names a gone row does not run
// (./nudges/evaluate.ts), nor an automation whose condition does (./automation/engine.ts), both rule lists say so, the delete dialogs count the
// rules, and merging two tags moves the rules and saved views along.
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { resolvePipelineStages } from '@/lib/pipelineStages';
import { conditionTagIds, readStoredRule, referencedRow, type AutomationAction, type AutomationCondition } from '@/lib/automation/rule';
import { readStoredNudge, type Segment } from '@/lib/nudges/rule';

export interface RuleRef {
  kind: 'tag' | 'documentRequirement' | 'goalTemplate' | 'cohort' | 'stage';
  id: string;
}

export const refKey = (ref: RuleRef) => `${ref.kind}:${ref.id}`;

export interface AutomationParts {
  conditions: readonly AutomationCondition[];
  actions: readonly AutomationAction[];
}

export const automationRefs = (rule: AutomationParts): RuleRef[] => [
  ...conditionTagIds(rule.conditions).map((id): RuleRef => ({ kind: 'tag', id })),
  ...rule.actions.map(referencedRow).filter((r) => r !== null),
];

export function nudgeRefs(segment: Segment): RuleRef[] {
  return segment.conditions.flatMap((c): RuleRef[] =>
    c.field === 'tag' ? [{ kind: 'tag', id: c.value }] : c.field === 'cohort' ? c.value.map((id) => ({ kind: 'cohort', id }))
      // "Not at stage X" stays true for everybody once X is gone, as it was while X stood empty.
      : c.field === 'stage' && c.op === 'in' ? c.value.map((id) => ({ kind: 'stage', id })) : [],
  );
}

/** Which of `refs` this org does not have (deleted, retired, or another org's), as `refKey()`s. */
export async function goneRefs(orgId: string, refs: readonly RuleRef[]): Promise<Set<string>> {
  const ids = (kind: RuleRef['kind']) => [...new Set(refs.filter((r) => r.kind === kind).map((r) => r.id))];
  const select = { id: true } as const;
  const found = async (kind: RuleRef['kind']) => {
    const id = { in: ids(kind) };
    if (id.in.length === 0) return [];
    if (kind === 'stage') {
      return (await resolvePipelineStages(orgId)).filter((s) => id.in.includes(s.key)).map((s) => refKey({ kind, id: s.key }));
    }
    const rows =
      kind === 'tag'
        ? await prisma.tag.findMany({ where: { orgId, id }, select })
        : kind === 'cohort'
          ? await prisma.cohort.findMany({ where: { orgId, id }, select })
          : kind === 'documentRequirement'
            ? await prisma.documentRequirement.findMany({ where: { orgId, id, active: true }, select })
            : await prisma.projectTaskTemplate.findMany({ where: { orgId, id, archivedAt: null }, select });
    return rows.map((r) => refKey({ kind, id: r.id }));
  };
  const there = new Set((await Promise.all((['tag', 'cohort', 'documentRequirement', 'goalTemplate', 'stage'] as const).map(found))).flat());
  return new Set(refs.map(refKey).filter((k) => !there.has(k)));
}

/** Does a segment name something gone? A cohort or stage list still works while one of them is there. */
export function segmentBroken(segment: Segment, gone: ReadonlySet<string>): boolean {
  return segment.conditions.some((c) =>
    c.field === 'tag' ? gone.has(refKey({ kind: 'tag', id: c.value })) : c.field === 'cohort' ? c.value.every((id) => gone.has(refKey({ kind: 'cohort', id })))
      : c.field === 'stage' && c.op === 'in' && c.value.every((id) => gone.has(refKey({ kind: 'stage', id }))),
  );
}

async function rulesOf(db: Prisma.TransactionClient, orgId: string) {
  const [nudges, automations] = await Promise.all([
    db.nudgeRule.findMany({ where: { orgId }, select: { id: true, trigger: true, segment: true } }),
    db.automationRule.findMany({ where: { orgId }, select: { id: true, conditions: true, actions: true } }),
  ]);
  return {
    nudges: nudges.flatMap((r) => { const s = readStoredNudge(r); return s ? [{ id: r.id, segment: s.segment }] : []; }),
    automations: automations.flatMap((r) => { const s = readStoredRule(r); return s ? [{ id: r.id, conditions: s.conditions, actions: s.actions }] : []; }),
  };
}

/** For a delete dialog: how many rules name this row. Only what is there, like `impactOf()`. */
export async function rulesNaming(orgId: string, ref: RuleRef): Promise<Record<string, number>> {
  const rules = await rulesOf(prisma, orgId);
  const names = (refs: RuleRef[]) => refs.some((r) => refKey(r) === refKey(ref));
  const counts = {
    nudgeRules: rules.nudges.filter((r) => names(nudgeRefs(r.segment))).length,
    automationRules: rules.automations.filter((r) => names(automationRefs(r))).length,
  };
  return Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0));
}

/** Tag `from` became tag `to` (a merge): rules and saved views that named it follow, in the merge's transaction. */
export async function moveTagReferences(tx: Prisma.TransactionClient, orgId: string, from: string, to: string): Promise<void> {
  const rules = await rulesOf(tx, orgId);
  for (const r of rules.nudges.filter((n) => nudgeRefs(n.segment).some((x) => x.kind === 'tag' && x.id === from))) {
    const conditions = r.segment.conditions.map((c) => (c.field === 'tag' && c.value === from ? { ...c, value: to } : c));
    await tx.nudgeRule.updateMany({ where: { id: r.id, orgId }, data: { segment: { conditions } } });
  }
  for (const r of rules.automations.filter((a) => automationRefs(a).some((x) => x.kind === 'tag' && x.id === from))) {
    const conditions = r.conditions.map((c) => (c.field === 'tag' && c.value === from ? { ...c, value: to } : c));
    const actions = r.actions.map((a) => ((a.type === 'addTag' || a.type === 'removeTag') && a.tagId === from ? { ...a, tagId: to } : a));
    await tx.automationRule.updateMany({ where: { id: r.id, orgId }, data: { conditions, actions } });
  }
  // Lists that take several tags keep them in `tags`, the ones with a single choice in `tag`.
  for (const v of await tx.savedView.findMany({ where: { orgId }, select: { id: true, filters: true } })) {
    const filters = v.filters as Prisma.JsonObject | null;
    const next = Object.fromEntries((['tags', 'tag'] as const).flatMap((k) => {
      const ids = typeof filters?.[k] === 'string' ? filters[k].split(',') : [];
      return ids.includes(from) ? [[k, [...new Set(ids.map((t) => (t === from ? to : t)))].join(',')]] : [];
    }));
    if (Object.keys(next).length > 0) await tx.savedView.updateMany({ where: { id: v.id, orgId }, data: { filters: { ...filters, ...next } } });
  }
}
