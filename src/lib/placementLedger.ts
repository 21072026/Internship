// The placement ledger's only writer of the stamp (#1765, docs/placements.md).
//
// Called by the `placement` subscriber of `pipeline.stage_change`
// (src/lib/events/subscribers/placement.ts), so EVERY stage write path — the
// board, the stage select, bulk advance, the accepted-offer auto-advance, the
// interview outcome, the account-event feed — stamps through the same code,
// because every one of them raises it through `commitStageMove()`.
//
// It reconciles rather than reacts: it reads the relation as it is NOW and lets
// `reconcilePlacement()` (src/lib/placementRule.ts) decide. A redelivered or
// out-of-order event therefore lands on the same row (at-least-once safe), and
// the unique `relationId` turns a concurrent double-create into one row.
//
// Observes only: no stage write, no relation status change, no notification.
// Server-only.

import { logger } from '@/lib/logger';
import { prisma } from '@/lib/prisma';
import { runWithOrg } from '@/lib/orgContext';
import { outcomeStageKeys } from '@/lib/pipelineStages';
import { verticalFor } from '@/lib/verticalContext';
import { verticalHasCapability } from '@/lib/verticals';
import { effectiveAttribution, initialLedgerState, placementCorrection, reconcilePlacement, type PlacementAction } from '@/lib/placementRule';
import { isUniqueViolation } from '@/lib/prismaErrors';

/**
 * Reconcile one relation's placement with its current stage and facts. Returns what it did.
 * `existingOnly`: correct a row that is there, never stamp a new one. For edits that are not
 * a stage move, because the date of the hire is the date of the move, not of the edit.
 */
export async function syncPlacementForRelation(
  relationId: string,
  { now = new Date(), existingOnly = false }: { now?: Date; existingOnly?: boolean } = {},
): Promise<PlacementAction['kind'] | 'correct'> {
  const relation = await prisma.mentorshipRelation.findUnique({
    where: { id: relationId },
    select: {
      id: true,
      orgId: true,
      menteeId: true,
      mentorId: true,
      companyId: true,
      pipelineStatus: true,
      kind: true,
      employmentAttribution: true,
      mentee: { select: { sourceId: true } },
    },
  });
  // A relation removed since the event, or one that belongs to no tenant
  // (Placement.orgId is required): nothing to account for.
  if (!relation || !relation.orgId) return 'none';
  const orgId = relation.orgId;

  return runWithOrg(orgId, async () => {
    // A sale is not a hire: a vertical without the `placements` module (the
    // MARKETING sales book) has no ledger, the same line
    // `validateEmploymentAttribution()` draws.
    if (!verticalHasCapability(await verticalFor(orgId), 'placements')) return 'none';

    const { finished } = await outcomeStageKeys(orgId);
    // COACHING is mentoring with no placement goal (#1503): it never counts.
    const inHireStage = relation.kind !== 'COACHING' && finished.includes(relation.pipelineStatus);
    const existing = await prisma.placement.findUnique({
      where: { relationId },
      select: { id: true, reversedAt: true, attribution: true, companyId: true, offerId: true, requisitionId: true, invoiceState: true },
    });
    if (!existing && existingOnly) return 'none';
    const action = reconcilePlacement({ inHireStage, existing });
    // The offer that made the hire, when there is one: it names the role
    // and, if the relation carries no company, the employer.
    const offer = inHireStage
      ? await prisma.offer.findFirst({
          where: { relationId, status: 'ACCEPTED' },
          orderBy: [{ decidedAt: 'desc' }, { createdAt: 'desc' }],
          select: { id: true, requisitionId: true, companyId: true },
        })
      : null;
    // What was learned or put right after the stamp.
    const correct = async (): Promise<boolean> => {
      if (!existing || !inHireStage) return false;
      const data = placementCorrection(existing, {
        attribution: relation.employmentAttribution,
        companyId: relation.companyId ?? (existing.companyId ? null : offer?.companyId ?? null),
        offer,
      });
      if (!data) return false;
      // Guarded on the invoice state we read: a row invoiced meanwhile stays as billed.
      const done = await prisma.placement.updateMany({ where: { relationId, invoiceState: existing.invoiceState }, data });
      return done.count > 0;
    };

    switch (action.kind) {
      case 'create': {
        const attribution = effectiveAttribution(relation.employmentAttribution);
        try {
          await prisma.placement.create({
            data: {
              orgId,
              relationId,
              menteeId: relation.menteeId,
              companyId: relation.companyId ?? offer?.companyId ?? null,
              offerId: offer?.id ?? null,
              requisitionId: offer?.requisitionId ?? null,
              creditedMentorId: relation.mentorId,
              sourceId: relation.mentee?.sourceId ?? null,
              placedAt: now,
              attribution,
              ...initialLedgerState(attribution),
            },
          });
        } catch (e) {
          // A concurrent delivery created it first — exactly one row, as wanted.
          if (isUniqueViolation(e)) return 'none';
          throw e;
        }
        return 'create';
      }
      case 'reinstate':
        // Guarded on the state we read, so two deliveries cannot both act.
        await prisma.placement.updateMany({ where: { relationId, reversedAt: { not: null } }, data: { reversedAt: null } });
        await correct();
        return 'reinstate';
      case 'reverse':
        await prisma.placement.updateMany({ where: { relationId, reversedAt: null }, data: { reversedAt: now } });
        return 'reverse';
      default:
        return (await correct()) ? 'correct' : 'none';
    }
  });
}

/**
 * After the commit of an edit that is not a stage move (the company, whose hire
 * it was, the kind, an accepted offer): the row already in the ledger follows.
 * Never fails the edit it runs behind; the next stage move reconciles again.
 */
export async function correctPlacements(relationIds: readonly string[]): Promise<void> {
  for (const relationId of relationIds) {
    try {
      await syncPlacementForRelation(relationId, { existingOnly: true });
    } catch (error) {
      logger.error('Placement correction failed', { error, relationId });
    }
  }
}
