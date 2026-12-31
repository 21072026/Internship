// What names a pipeline stage by its key (#4845). Server-only.
//
// A stage key is a plain string everywhere it is stored, so removing the stage
// leaves behind the document it asked for, the survey it sent, the rules it
// started, its waiting limit and the settings that point at it. None of them
// fails: they just stop. The editor counts them before it saves.
import { prisma } from '@/lib/prisma';
import { orgWhere, withinTenant } from '@/lib/tenantFilter';
import { readStoredRule } from '@/lib/automation/rule';
import { readStoredNudge } from '@/lib/nudges/rule';
import { DEFAULT_EVALUATION_SCHEDULE } from '@/lib/evaluationDueRule';
import { DEFAULT_FIRST_CONTACT_TARGET } from '@/lib/firstContactAdvanceRule';
import { scheduledAudienceCounts } from '@/lib/scheduledAudience';
import { readStepPayload } from '@/lib/programJourneyRule';
import { resolveSettingRaw } from '@/lib/settingsResolver';

/** Per stage key: how many of each kind name it. Kinds have a label in `pipelineStages.usedBy`. */
export type StageReferences = Record<string, Record<string, number>>;

export async function stageReferences(orgId: string): Promise<StageReferences> {
  const [documents, surveys, automations, nudges, limits, announcements, steps, mode, target, interim, final] = await Promise.all([
    prisma.documentRequirement.findMany({ where: { orgId, active: true, appliesToStage: { not: null } }, select: { appliesToStage: true } }),
    prisma.surveyCampaign.findMany({ where: withinTenant({ active: true, trigger: 'STAGE_ENTERED' as const }, await orgWhere(orgId)), select: { stageKey: true } }),
    prisma.automationRule.findMany({ where: { orgId, enabled: true }, select: { stageKey: true, conditions: true, actions: true } }),
    prisma.nudgeRule.findMany({ where: { orgId, enabled: true }, select: { trigger: true, segment: true } }),
    prisma.stageSla.findMany({ where: { orgId, days: { not: null } }, select: { stageKey: true }, distinct: ['stageKey'] }),
    scheduledAudienceCounts(orgId, 'stages'),
    prisma.programStep.findMany({ where: withinTenant({ anchor: 'STAGE_ENTRY', publishedAt: { not: null }, archivedAt: null }, await orgWhere(orgId)), select: { payload: true } }),
    resolveSettingRaw('firstContactAutoAdvance', { orgId }),
    resolveSettingRaw('firstContactTargetStage', { orgId }),
    resolveSettingRaw('evaluationInterimStage', { orgId }),
    resolveSettingRaw('evaluationFinalStage', { orgId }),
  ]);

  const out: StageReferences = {};
  const add = (kind: string, keys: Iterable<string | null>) => {
    // One rule that names a stage twice is still one rule.
    for (const key of new Set(keys)) {
      if (!key || key === 'off') continue;
      out[key] ??= {};
      out[key][kind] = (out[key][kind] ?? 0) + 1;
    }
  };

  for (const d of documents) add('documentRequirements', [d.appliesToStage]);
  for (const s of surveys) add('surveyCampaigns', [s.stageKey]);
  for (const r of automations) {
    const named = (readStoredRule(r)?.conditions ?? []).flatMap((c) => ((c.field === 'fromStage' || c.field === 'toStage') && c.op === 'in' ? c.value : []));
    add('automationRules', [r.stageKey, ...named]);
  }
  for (const r of nudges) add('nudgeRules', (readStoredNudge(r)?.segment.conditions ?? []).flatMap((c) => (c.field === 'stage' && c.op === 'in' ? c.value : [])));
  for (const l of limits) add('stageLimits', [l.stageKey]);
  for (const [key, n] of Object.entries(announcements)) for (let i = 0; i < n; i++) add('scheduledAnnouncements', [key]);
  for (const s of steps) add('journeySteps', [readStepPayload(s.payload).stageKey ?? null]);
  if (mode === 'on') add('firstContact', [target || DEFAULT_FIRST_CONTACT_TARGET]);
  add('evaluationReminders', [interim || DEFAULT_EVALUATION_SCHEDULE.INTERIM.stageKey]);
  add('evaluationReminders', [final || DEFAULT_EVALUATION_SCHEDULE.FINAL.stageKey]);
  return out;
}
