import type { Dictionary } from '@/i18n/dictionaries';
import type { Locale } from '@/i18n/config';
import { codesInLog, type LogName } from '@/lib/logDetailRule';
import { settingNames } from '@/lib/settingNames';
import { resolvePipelineStages, stageLabel } from '@/lib/pipelineStages';

/**
 * The codes a log line is written in (a pipeline stage, an application's stage,
 * a request's status, why a pairing ended), as the reader's screens call them.
 * They join the names of `logNames()`: a screen swaps codes and ids alike. Only
 * the kinds the row is about are looked up, so another module's `NEW` stays one.
 */
export async function logWords(
  rows: { action?: string; targetType?: string | null; detail: string | null }[],
  { orgId, locale, t }: { orgId: string | null | undefined; locale: Locale; t: Dictionary },
): Promise<Record<string, LogName>> {
  const words: Record<string, LogName> = {};
  const codes = (...types: string[]) => new Set(rows.filter((r) => types.includes(r.targetType ?? '')).flatMap((r) => codesInLog(r.detail)));
  const say = (from: Record<string, string>, used: Set<string>) => {
    for (const code of used) if (Object.hasOwn(from, code)) words[code] = { name: from[code], href: null };
  };

  // The audit trail has no target type; there the action says what a row is about.
  const ofAction = (action: string) => rows.filter((r) => r.action === action);
  if (ofAction('setting.changed').length > 0) {
    for (const [key, name] of Object.entries(settingNames(t))) words[key] = { name, href: null };
  }
  // Some settings hold a stage.
  const holdStages = [...ofAction('org.pipeline_stages_replaced'), ...ofAction('setting.changed')].flatMap((r) => codesInLog(r.detail));
  const invited = rows.filter((r) => r.action?.startsWith('invite.')).flatMap((r) => codesInLog(r.detail));
  say(Object.fromEntries(Object.entries(t.roleNames).map(([role, name]) => [role.toUpperCase(), name])), new Set(invited));

  const pairing = new Set([...codes('relation', 'MentorshipRelation', 'statusChange'), ...holdStages]);
  if (pairing.size > 0) {
    const stages = await resolvePipelineStages(orgId, locale);
    say(Object.fromEntries(stages.map((s) => [s.key, stageLabel(stages, s.key, locale)])), pairing);
    say({ ...t.changeMentor.reasons, sales_handoff: t.logDetail.salesHandoff }, pairing);
  }
  const application = codes('application');
  say(t.interviewPanel.applicationStages, application);
  say(t.dispositionCodes, application);
  const { new: NEW, contacted: CONTACTED, closed: CLOSED } = t.companyInquiriesAdmin.status;
  say({ NEW, CONTACTED, CLOSED }, codes('company_inquiry'));
  return words;
}
