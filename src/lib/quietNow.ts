import { quietRelationWhere } from '@/lib/lastContact';
import { resolvePipelineStages } from '@/lib/pipelineStages';
import { reminderDaysReader } from '@/lib/relationHealthLive';
import { DAY_MS } from '@/lib/stageClock';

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
