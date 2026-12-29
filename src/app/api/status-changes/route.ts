import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { z } from 'zod';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { inCallerTenant } from '@/lib/tenantFilter';
import { isStageTransition, statusChangeData, validateDropoffReason, validateEmploymentAttribution } from '@/lib/stageChange';
import { runStageChangeEffects } from '@/lib/stageChangeEffects';
import { commitStageMove } from '@/lib/stageMove';
import { stageTrialWindow } from '@/lib/trialWindow';
import { recordPairActivity } from '@/lib/metering';

// Stage key is a free string now (#747) so tenant-defined stages are accepted.
const stage = z.string().min(1).max(60);
const schema = z.object({
  relationId: z.string().min(1),
  fromStatus: stage,
  toStatus: stage,
  createdAt: z.iso.datetime().optional(),
  // Drop-off reason (#810) — z.string() + a central whitelist (src/lib/dropoffReasons.ts),
  // never z.enum. Required by validateDropoffReason() when toStatus is a
  // negative/off-path stage in the relation's org pipeline.
  reasonCode: z.string().max(40).optional(),
  reasonNote: z.string().max(2000).optional(),
  // Whose outcome a hire is (#1503); whitelisted by validateEmploymentAttribution().
  employmentAttribution: z.string().max(24).optional(),
});

// POST — admin manually adds a stage-history entry to correct the audit trail.
export async function POST(request: Request) {
  const gate = await requirePermission('pipeline.transition', { request: request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  return await withTenantScope(session, async () => {
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
    }

    const { relationId, fromStatus, toStatus, createdAt, reasonCode, reasonNote, employmentAttribution } = parsed.data;
    const relation = await prisma.mentorshipRelation.findUnique({ where: { id: relationId } });
    // Another tenant's relation answers like a missing one, flag on or off (#2542).
    if (!relation || !(await inCallerTenant(relation.orgId, resolveOrgId(session)))) {
      return NextResponse.json({ error: 'Relation not found' }, { status: 404 });
    }

    const isBackdated = !!createdAt;
    // Live moves compare against the authoritative current row. Backdated
    // corrections describe an old hop, so only their own from → to decides
    // whether they are a no-op.
    if (
      (!isBackdated && toStatus === relation.pipelineStatus) ||
      (isBackdated && !isStageTransition(fromStatus, toStatus))
    ) {
      return NextResponse.json({ change: null, changed: false });
    }

    const reasonCheck = await validateDropoffReason({ orgId: relation.orgId, toStatus, reasonCode, reasonNote });
    if (!reasonCheck.ok) {
      return NextResponse.json({ error: reasonCheck.error }, { status: 400 });
    }
    const attributionCheck = await validateEmploymentAttribution({
      orgId: relation.orgId,
      toStatus,
      attribution: employmentAttribution,
    });
    if (!attributionCheck.ok) {
      return NextResponse.json({ error: attributionCheck.error, code: 'invalid_attribution' }, { status: 400 });
    }

    // A backdated entry is a history correction and must not move the
    // relation's CURRENT stage (it may legitimately describe an old hop the
    // pipeline has long passed). A non-backdated entry is a real stage move
    // (#926): pipelineStatus is updated in the same transaction — the audit
    // row and the live stage can never diverge — and the mentee notification
    // + pipeline.stage_change webhook fire like on every other write path.
    const applyToRelation = !isBackdated && toStatus !== relation.pipelineStatus;

    // Built through the shared gate (#934) rather than inline: it is the one
    // place that refuses a from === to row. The early return above has already
    // handled the no-op cases, so this is non-null here — the fallback keeps
    // the guarantee true if that reasoning ever stops holding.
    const changeData = statusChangeData({
      relationId,
      fromStatus: isBackdated ? fromStatus : relation.pipelineStatus,
      toStatus,
      changedById: session.user.id,
      reasonCode,
      reasonNote,
      ...(createdAt ? { createdAt: new Date(createdAt) } : {}),
    });
    if (!changeData) {
      return NextResponse.json({ change: null, changed: false });
    }

    // A live move into TRIAL_ACTIVE stamps the trial window with the stage
    // (#2551). A backdated entry never reaches here with applyToRelation set.
    const trialWindow = applyToRelation
      ? await stageTrialWindow({ orgId: relation.orgId, toStage: toStatus, enteredAt: new Date(), existing: relation })
      : {};
    // A live move writes its history row and its event with the stage (#1680);
    // a backdated correction is the history row alone.
    const change = applyToRelation
      ? await prisma.$transaction(async (tx) => {
          await tx.mentorshipRelation.update({
            where: { id: relationId },
            data: {
              pipelineStatus: toStatus,
              ...trialWindow,
              // Stored only on a live move into the hire stage, where it belongs (#1503).
              ...(attributionCheck.hireStage && employmentAttribution ? { employmentAttribution } : {}),
            },
          });
          return commitStageMove(tx, { relation, toStatus, actor: { id: session.user.id }, reasonCode, reasonNote });
        })
      : await prisma.statusChange.create({ data: changeData });

    if (applyToRelation) {
      await runStageChangeEffects({
        relationId,
        menteeId: relation.menteeId,
        orgId: relation.orgId,
        from: relation.pipelineStatus,
        to: toStatus,
        reasonCode,
      });
    }

    // Metering signal (#1750) — volume, not the pair count. See the note in
    // /api/interactions; a stage move is the cheapest of the three signals to
    // emit here because the relation (and its tenant) is already in hand.
    recordPairActivity(relation.orgId);

    return NextResponse.json({ change, changed: true }, { status: 201 });
  });
}
