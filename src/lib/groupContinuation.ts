import type { Prisma } from '@prisma/client';
import { carrySeats, openSeatsOf } from '@/lib/relationParticipants';
import { resolveStartStage } from '@/lib/pipelineStages';
import { stageTrialWindow } from '@/lib/trialWindow';

/**
 * The person a GROUP is recorded under left it (a re-match, a promotion), so
 * that relation has just ended. The others did not leave: they go on in a new
 * group with the same mentor, the longest-seated of them as its first mentee.
 * Before, the group ended for everybody and nobody was told (#4781).
 *
 * Call it inside the transaction that ended the relation, after the end. No
 * `previousRelationId`: that chain is ONE person's journey (docs/mentor-transfer.md),
 * and this relation is another person's. Returns the new relation's id, or null
 * when it was no group or nobody is left in it.
 */
export async function continueGroupWithout(tx: Prisma.TransactionClient, endedRelationId: string): Promise<string | null> {
  const old = await tx.mentorshipRelation.findUnique({
    where: { id: endedRelationId },
    select: { orgId: true, mentorId: true, menteeId: true, relationType: true, kind: true, cohortId: true, expectedEndDate: true, expectedMeetingIntervalWeeks: true, durationExtendedCount: true },
  });
  if (!old || old.relationType !== 'GROUP') return null;
  const next = (await openSeatsOf(tx, endedRelationId)).find((s) => s.role === 'MENTEE' && s.userId !== old.menteeId);
  if (!next) return null;
  const now = new Date();
  const pipelineStatus = await resolveStartStage(old.orgId);
  const created = await tx.mentorshipRelation.create({
    data: {
      ...old,
      menteeId: next.userId,
      startDate: now,
      pipelineStatus,
      ...(await stageTrialWindow({ orgId: old.orgId, toStage: pipelineStatus, enteredAt: now })),
      funnelEnteredAt: old.kind === 'PLACEMENT' ? now : null,
    },
    select: { id: true, mentorId: true, menteeId: true },
  });
  await carrySeats(tx, endedRelationId, created);
  return created.id;
}
