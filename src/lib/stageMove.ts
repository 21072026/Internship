import type { Prisma, StatusChange } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity';
import { emitInTransaction } from '@/lib/events/emit';
import { runStageChangeEffects } from '@/lib/stageChangeEffects';
import { stageTrialWindow } from '@/lib/trialWindow';
import { statusChangeData } from '@/lib/stageChange';
import { AlreadyMentoredError, findActiveMentorship, lockMentees } from '@/lib/activeMentorship';
import { raiseLifecycleChanged } from '@/lib/lifecycleEvents';
import { ACTIVE, ENDED_EARLY, effectiveLifecycleState, type RelationLifecycleState } from '@/lib/relationLifecycle';
import { lossColumns, lossTransition } from '@/lib/winBackRule';

// A single relation moving one stage, as ONE write path (#2658).
//
// This is what `PUT /api/mentorship/[id]` did inline: the column patch (the
// stage, plus the trial window a move into TRIAL_ACTIVE stamps, #2551), and
// after the write the audit row (#934), the activity entry and the shared
// effects: notification, webhook and stage deadline/SLA (#926). It was
// extracted so that a second caller, the accepted-offer auto-advance, does not
// hand-roll a fork of it (#1880 is what those forks cost).
//
// It has three parts, because callers write differently:
//   stageMoveData()    the columns, merged into whatever update the caller does;
//   commitStageMove()  IN the caller's transaction: the StatusChange row and
//                      the `pipeline.stage_change` event (#1680), so stage,
//                      history and event land together or not at all;
//   recordStageMove()  AFTER the commit: the activity line and the effects.
// `moveStage()` is all three for the common case, one guarded update. The
// drop-off reason check (`validateDropoffReason`) stays with the caller, BEFORE
// any write, because a refused reason must never leave a moved relation behind.

export interface StageMoveRelation {
  id: string;
  menteeId: string;
  orgId: string | null;
  /** Whether the record is open: a move into or out of DEAL_LOST closes or reopens it (#2847). */
  status: string;
  lifecycleState: string | null;
  /** The stage BEFORE the move: the audit row's `fromStatus`. */
  pipelineStatus: string;
  trialStartedAt?: Date | null;
  trialEndsAt?: Date | null;
}

/** The lifecycle half of a move into or out of DEAL_LOST (#2847, lossTransition()), or null. */
function lifecycleMove(relation: StageMoveRelation, toStatus: string): { from: RelationLifecycleState; to: RelationLifecycleState } | null {
  const change = lossTransition(relation, toStatus);
  if (!change) return null;
  return { from: effectiveLifecycleState(relation), to: change === 'close' ? ENDED_EARLY : ACTIVE };
}

/** The columns a move to `toStatus` writes. The caller has already established that it IS a move. */
export async function stageMoveData(
  relation: StageMoveRelation,
  toStatus: string,
  enteredAt: Date = new Date(),
): Promise<Prisma.MentorshipRelationUncheckedUpdateInput> {
  return {
    pipelineStatus: toStatus,
    ...lossColumns(relation, toStatus, enteredAt),
    ...(await stageTrialWindow({
      orgId: relation.orgId,
      toStage: toStatus,
      enteredAt,
      existing: relation,
    })),
  };
}

type StageMoveActor = { id: string; email?: string | null } | null;

interface StageMove {
  /** Still carries the OLD stage. */
  relation: StageMoveRelation;
  toStatus: string;
  /** `null` for a move the system made on its own (#2527): never a stand-in person. */
  actor: StageMoveActor;
  reasonCode?: string | null;
  reasonNote?: string | null;
}

/**
 * The FIRST statement of a transaction that ends in `commitStageMove()`: a move out
 * of DEAL_LOST reopens the record, and an assignment of the same person running at
 * the same moment must wait for it (#2286). Any other move locks nothing.
 */
export async function lockForStageMove(tx: Prisma.TransactionClient, move: Pick<StageMove, 'relation' | 'toStatus'>): Promise<void> {
  if (lifecycleMove(move.relation, move.toStatus)?.to === ACTIVE) await lockMentees(tx, [move.relation.menteeId]);
}

/**
 * The durable half, inside the transaction that writes the stage: the history
 * row and the event. A failure rejects and rolls the move back. A from === to
 * entry writes nothing (`statusChangeData` refuses it). Throws
 * AlreadyMentoredError when leaving DEAL_LOST would reopen the record beside
 * another open one; a caller that can start there answers it with 409.
 */
export async function commitStageMove(tx: Prisma.TransactionClient, move: StageMove): Promise<StatusChange | null> {
  const { relation, toStatus, actor } = move;
  const row = statusChangeData({
    relationId: relation.id,
    fromStatus: relation.pipelineStatus,
    toStatus,
    changedById: actor?.id ?? null,
    reasonCode: move.reasonCode ?? undefined,
    reasonNote: move.reasonNote ?? undefined,
  });
  if (!row) return null;
  const lifecycle = lifecycleMove(relation, toStatus);
  if (lifecycle) {
    // Reopening is a second assignment by another name (#419): refused, and the
    // whole move with it, when the person has an open record elsewhere by now.
    if (lifecycle.to === ACTIVE) {
      const active = await findActiveMentorship(tx, relation.menteeId, { exceptRelationId: relation.id });
      if (active) throw new AlreadyMentoredError(relation.menteeId, active.id);
    }
    // The lifecycle history names a person; a system's move is in the stage history.
    if (actor) {
      await tx.relationLifecycleEvent.create({
        data: { relationId: relation.id, fromState: lifecycle.from, toState: lifecycle.to, changedById: actor.id },
      });
    }
  }
  const change = await tx.statusChange.create({ data: row });
  await emitInTransaction(
    tx,
    'pipeline.stage_change',
    { relationId: relation.id, from: relation.pipelineStatus, to: toStatus },
    { orgId: relation.orgId, actor: actor ? { id: actor.id, type: 'user' } : { type: 'system' } },
  );
  return change;
}

/** The bus event of a close or reopen, after the commit. */
export async function raiseStageLifecycle(move: Pick<StageMove, 'relation' | 'toStatus' | 'actor'>): Promise<void> {
  const lifecycle = lifecycleMove(move.relation, move.toStatus);
  if (!lifecycle) return;
  await raiseLifecycleChanged({ relationId: move.relation.id, orgId: move.relation.orgId, ...lifecycle, reasonCode: null, actorId: move.actor?.id ?? null });
}

/**
 * Everything that follows a COMMITTED move: the activity entry, and the
 * notification and SLA effects. The caller has run `commitStageMove()` in the
 * transaction that wrote the stage.
 */
export async function recordStageMove(opts: StageMove & {
  /** The same request set `stageDeadline` by hand, so the stage default must not overwrite it (#817). */
  deadlineSetByCaller?: boolean;
  /** Extra words for the activity line, e.g. what caused a move nobody dragged. */
  cause?: string;
  /**
   * Suppress the mentee notification (the event is untouched): bulk advance
   * guarantees one notification per PERSON when a mentee has two active
   * relations in the batch (#886).
   */
  skipNotify?: boolean;
  /** The request a person made, for the activity entry's address. */
  request?: Request;
}): Promise<void> {
  const { relation, toStatus, actor } = opts;
  if (relation.pipelineStatus === toStatus) return;
  await logActivity({
    // A move nobody made (the account-event feed, the auto-advance) has no
    // actor to read the org from, and a sessionless caller binds no tenant
    // scope: the relation's own org, or the entry would belong to nobody.
    // A person's move keeps resolving through the actor, exactly as before.
    ...(actor ? {} : { orgId: relation.orgId }),
    action: 'pipeline.stage_change',
    actorId: actor?.id ?? null,
    actorEmail: actor?.email ?? null,
    request: opts.request,
    targetType: 'relation',
    targetId: relation.id,
    detail: `${relation.pipelineStatus} → ${toStatus}${opts.cause ? ` (${opts.cause})` : ''}`,
  });
  await raiseStageLifecycle(opts);
  await runStageChangeEffects({
    relationId: relation.id,
    menteeId: relation.menteeId,
    orgId: relation.orgId,
    from: relation.pipelineStatus,
    to: toStatus,
    reasonCode: opts.reasonCode,
    deadlineSetByCaller: opts.deadlineSetByCaller,
    skipNotify: opts.skipNotify,
  });
}

/**
 * One guarded move, start to finish. `where` narrows the row further than its
 * id and its current stage (an org, `status: 'ACTIVE'`). False when nothing
 * matched: somebody moved the record first, and nothing was written or told.
 */
export async function moveStage(
  opts: Parameters<typeof recordStageMove>[0] & { where?: Prisma.MentorshipRelationWhereInput },
): Promise<boolean> {
  const { where, ...move } = opts;
  const { relation, toStatus } = move;
  const data = await stageMoveData(relation, toStatus);
  const moved = await prisma.$transaction(async (tx) => {
    await lockForStageMove(tx, move);
    const { count } = await tx.mentorshipRelation.updateMany({
      where: { ...where, id: relation.id, pipelineStatus: relation.pipelineStatus },
      data,
    });
    if (count === 0) return false;
    await commitStageMove(tx, move);
    return true;
  });
  if (moved) await recordStageMove(move);
  return moved;
}
