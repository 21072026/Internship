import type { Prisma } from '@prisma/client';
import {
  effectiveLifecycleState,
  stageClockPatch,
  statusForLifecycle,
  type RelationLifecycleState,
} from '@/lib/relationLifecycle';

export class RelationChangedError extends Error {}

/** The 409 for `false`: paused, resumed or ended by somebody else meanwhile. */
export const RELATION_CHANGED_BODY = { error: 'The pairing changed meanwhile', code: 'lifecycle_conflict' } as const;

/**
 * Close a live pairing inside the caller's transaction: the state columns and
 * the line in its history, together. For the operations that end a pairing on
 * the way to something else (a change of mentor, a re-match, a win-back, a
 * promotion); POST /api/mentorship/[id]/lifecycle writes the same for a plain end.
 * Those operations used to set the columns alone, so the pairing's history
 * stopped before its end.
 *
 * `false` = the pairing is no longer as the caller read it, nothing written.
 */
export async function endRelation(
  tx: Prisma.TransactionClient,
  relation: { id: string; status: string; lifecycleState: string | null; stageDeadline: Date | null; stageDeadlineRemainingDays: number | null },
  end: {
    to: RelationLifecycleState;
    reasonCode?: string | null;
    /** Keep the reason out of the history line: the mentor reads that, and is not told why they were replaced (#1801). */
    reasonHidden?: boolean;
    /** `null` for an end nobody made by hand (an ingested event): the history names people only. */
    actorId: string | null;
    now?: Date;
    /** What else must still hold on the row. */
    where?: Prisma.MentorshipRelationWhereInput;
  },
): Promise<boolean> {
  const now = end.now ?? new Date();
  const from = effectiveLifecycleState(relation);
  const { count } = await tx.mentorshipRelation.updateMany({
    where: { ...end.where, id: relation.id, status: 'ACTIVE', lifecycleState: relation.lifecycleState },
    data: {
      lifecycleState: end.to,
      status: statusForLifecycle(end.to),
      pausedAt: null,
      ...stageClockPatch(from, end.to, relation, now),
      completedAt: now,
      ...(end.reasonCode ? { endReasonCode: end.reasonCode } : {}),
    },
  });
  if (count === 0) return false;
  if (end.actorId) {
    await tx.relationLifecycleEvent.create({
      data: { relationId: relation.id, fromState: from, toState: end.to, reasonCode: end.reasonHidden ? null : end.reasonCode ?? null, changedById: end.actorId },
    });
  }
  return true;
}
