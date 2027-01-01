import { quietRelationWhere } from '@/lib/lastContact';
import { resolvePipelineStages } from '@/lib/pipelineStages';
import { reminderDaysReader } from '@/lib/relationHealthLive';
import { customerDateWhere } from '@/lib/customerDates';
import { ENDING_FILTER, endingLeadDays } from '@/lib/relationEnding';
import { activeRelationWhere } from '@/lib/relationLifecycle';
import { resolveSetting } from '@/lib/settingsResolver';
import { settingsOrgOfRow } from '@/lib/settingsOrg';
import { CLOCK_RUNS_FOR, DAY_MS, stoppedStageKeys } from '@/lib/stageClock';
import { followUpFilterWhere, isQuietFilter } from '@/lib/unassignedCandidates';

/**
 * The open records nobody was in contact with for as long as the organisation's
 * mentor reminder waits, as of now. The dashboard, the candidates list
 * (`?status=quiet`) and the staff lists count by this one where, so a number and
 * the list it opens are the same people.
 */
export async function quietNowWhere(orgId: string | null) {
  const [stages, days] = await Promise.all([resolvePipelineStages(orgId), reminderDaysReader()(orgId)]);
  return quietRelationWhere(stages, new Date(Date.now() - days * DAY_MS));
}

/**
 * Live, unpaused pairs whose agreed end falls within the organisation's
 * ending-soon lead, or has passed: nothing closes them by itself
 * (src/lib/relationEnding.ts), so somebody has to end or extend them.
 */
export async function endingPairWhere(orgId: string | null) {
  const lead = endingLeadDays(await resolveSetting('relationEndingLeadDays', { orgId: await settingsOrgOfRow(orgId) }));
  return { ...activeRelationWhere(), expectedEndDate: { lte: new Date(Date.now() + lead * DAY_MS) } };
}

/**
 * The pairings waiting for somebody: `quiet`, `follow-up-late` or `no-follow-up`,
 * the same sets the candidates list names so, `ending`, and the two customer dates (src/lib/customerDates.ts). Null for any other value.
 */
export async function pairAttentionWhere(value: string | null, orgId: string | null) {
  // Somebody put aside until a date is not waiting, as on the candidates list.
  if (isQuietFilter(value)) return { ...(await quietNowWhere(orgId)), mentee: CLOCK_RUNS_FOR };
  if (value === ENDING_FILTER) return endingPairWhere(orgId);
  const dated = customerDateWhere(value);
  if (dated) return dated;
  if (!followUpFilterWhere(value, [])) return null;
  return followUpFilterWhere(value, stoppedStageKeys(await resolvePipelineStages(orgId)));
}
