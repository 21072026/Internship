import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { withApiKey } from '@/lib/apiKey';
import { apiError, apiNotFound, apiOk } from '@/lib/api/v1';
import { apiWrite, writeOk } from '@/lib/api/v1Write';
import { relationshipSelect, serializeRelationship } from '@/lib/api/v1Resources';
import { resolvePipelineStages } from '@/lib/pipelineStages';
import { isStageTransition, validateDropoffReason } from '@/lib/stageChange';
import { moveStage } from '@/lib/stageMove';
import { canTransition } from '@/lib/stageGate';
import { AlreadyMentoredError } from '@/lib/activeMentorship';
import { isMovableRecord } from '@/lib/winBackRule';

// PATCH /api/v1/relationships/{id}/stage (#1996) — move a relationship's
// pipeline stage from another system.
//
// Through the ONE stage write path (#2658, src/lib/stageMove.ts), never a bare
// `pipelineStatus` update: stageMoveData() is the column patch the UI writes,
// recordStageMove() the StatusChange row, the activity entry and the
// notification / `pipeline.stage_change` webhook / SLA effects — so a move made
// by an ATS is exactly as loud as one dragged on the board.
//
// Refusals, all before anything is written:
//   - a stage key the organisation does not have → 422 (keys, not labels)
//   - a move into an off-path stage without a valid reasonCode → 422, the same
//     drop-off rule the UI enforces (validateDropoffReason)
//   - a relationship that is not ACTIVE → 409 invalid_transition with the
//     current stage: a finished relationship's stage is history
//   - the target stage's entry gate is not met → 409 stage_gate_blocked with
//     the structured `gate` (#1589, src/lib/stageGate.ts)
//   - the stage changed between the read and the write → 409 stage_conflict
//     (a guarded updateMany, so two writers cannot both move it)
// The stage it already has is a 200 with `changed: false` and no history row.
const schema = z.strictObject({
  stage: z.string().trim().min(1).max(60),
  reasonCode: z.string().trim().max(40).optional(),
  reasonNote: z.string().trim().max(2000).optional(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withApiKey(request, 'relationships:write', (key) =>
    apiWrite(request, key, schema, async (body) => {
      const relation = await prisma.mentorshipRelation.findFirst({
        where: { id, orgId: key.orgId },
        select: { id: true, menteeId: true, orgId: true, cohortId: true, companyId: true, kind: true, status: true, lifecycleState: true, pipelineStatus: true, trialStartedAt: true, trialEndsAt: true },
      });
      if (!relation) return apiNotFound();

      const stages = await resolvePipelineStages(key.orgId);
      if (!stages.some((s) => s.key === body.stage)) {
        return apiError(422, 'validation_failed', 'The request body is invalid', undefined, {
          errors: [{ path: 'stage', code: 'unknown_stage', message: `not a stage key of this organisation: ${stages.map((s) => s.key).join(', ')}` }],
        });
      }
      // An open record, or one its loss closed (#2847): that move reopens it.
      if (!isMovableRecord(relation)) {
        return apiError(409, 'invalid_transition', 'The relationship is not active', 'Only an active relationship can change stage.', {
          currentStage: relation.pipelineStatus,
          status: relation.status,
        });
      }
      if (!isStageTransition(relation.pipelineStatus, body.stage)) {
        const unchanged = await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id }, select: relationshipSelect });
        return apiOk(serializeRelationship(unchanged), undefined, { changed: false });
      }
      const reason = await validateDropoffReason({ orgId: key.orgId, toStatus: body.stage, reasonCode: body.reasonCode, reasonNote: body.reasonNote });
      if (!reason.ok) {
        return apiError(422, 'validation_failed', 'The request body is invalid', undefined, {
          errors: [{ path: body.reasonCode ? 'reasonNote' : 'reasonCode', code: 'dropoff_reason', message: reason.error }],
        });
      }
      // The stage's entry gate (#1589) — the same answer the board gets. The
      // key's `relationships:write` scope stands in for the capability half.
      const gate = await canTransition({ apiKey: true }, relation, body.stage, 'en');
      if (gate) {
        return apiError(409, 'stage_gate_blocked', 'The stage entry conditions are not met', 'Satisfy what `gate` names, then retry.', { gate });
      }

      const moved = await moveStage({
        relation,
        toStatus: body.stage,
        // An API key is not a person: the move is recorded as the system's,
        // with the key named in the activity line.
        actor: null,
        reasonCode: body.reasonCode ?? null,
        reasonNote: body.reasonNote ?? null,
        cause: `api key ${key.id}`,
        where: { orgId: key.orgId, status: relation.status },
      }).catch((e: unknown) => {
        if (e instanceof AlreadyMentoredError) return 'already_mentored' as const;
        throw e;
      });
      if (moved === 'already_mentored') {
        return apiError(409, 'invalid_transition', 'The mentee has another active relationship', 'A lost relationship reopens only while no other one is active.', {
          currentStage: relation.pipelineStatus,
          status: relation.status,
        });
      }
      if (!moved) {
        const now = await prisma.mentorshipRelation.findUnique({ where: { id }, select: { pipelineStatus: true } });
        return apiError(409, 'stage_conflict', 'The stage changed meanwhile', 'Read the relationship again and retry.', {
          currentStage: now?.pipelineStatus ?? null,
        });
      }

      const updated = await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id }, select: relationshipSelect });
      return writeOk(apiOk(serializeRelationship(updated), undefined, { changed: true }), {
        action: 'api.relationship.stage',
        targetType: 'relation',
        targetId: id,
        detail: `${relation.pipelineStatus} → ${body.stage}`,
      });
    }),
  );
}
