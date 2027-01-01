import { quietRelationWhere } from '@/lib/lastContact';
import { resolvePipelineStages } from '@/lib/pipelineStages';
import { reminderDaysReader } from '@/lib/relationHealthLive';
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
 * The pairings waiting for somebody: `quiet`, `follow-up-late` or `no-follow-up`,
 * the same sets the candidates list names so. Null for any other value.
 */
export async function pairAttentionWhere(value: string | null, orgId: string | null) {
  // Somebody put aside until a date is not waiting, as on the candidates list.
  if (isQuietFilter(value)) return { ...(await quietNowWhere(orgId)), mentee: CLOCK_RUNS_FOR };
  if (!followUpFilterWhere(value, [])) return null;
  return followUpFilterWhere(value, stoppedStageKeys(await resolvePipelineStages(orgId)));
}
