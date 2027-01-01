import { dateText } from '@/lib/dateInput';
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { requireCapability } from '@/lib/capabilityGate';
import type { Session } from 'next-auth';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { authOptions } from '@/lib/auth';
import { resolveOrgId } from '@/lib/orgScope';
import { prisma } from '@/lib/prisma';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { startOfUtcDay } from '@/lib/calendarDay';
import { withTenantScope } from '@/lib/orgContext';
import { logActivity } from '@/lib/activity';
import {
  canPerformAction,
  canSeeCompensation,
  compensationSelect,
  isDeclineReasonCode,
  letterSelect,
  isOfferAction,
  transitionForAction,
} from '@/lib/offers';
import { requirePermission, requireRoleOrPermission } from '@/lib/authz';
import { validateCompensation, type CompensationFields } from '@/lib/compensation';
import { compensationInputShape, mergeCompensation, pickCompensationInput } from '@/lib/compensationInput';
import { notifyOfferSent, notifyOfferDecided, notifyOfferWithdrawn } from '@/lib/offerNotify';
import { validateOfferRequisition } from '@/lib/requisitions';
import { applyAcceptedOffer, requisitionCountDetail, type RequisitionCount } from '@/lib/hiringOutcome';
import { advanceOnAcceptedOffer } from '@/lib/offerAutoAdvance';
import { advanceApplicationOnAcceptedOffer, advanceApplicationOnSentOffer } from '@/lib/applicationStage';
import { stageTransaction } from '@/lib/applicationStageEvents';
import { raiseOfferEvent } from '@/lib/offerEvents';
import { emit } from '@/lib/events/emit';
import { logger } from '@/lib/logger';
import { correctPlacements } from '@/lib/placementLedger';
import { renderLetterForOffer } from '@/lib/offerLetterServer';
import { clientIp } from '@/lib/clientIp';
import { withRequestScope } from '@/lib/requestContext';
import { TEXT_LIMITS } from '@/lib/textLimits';

const baseSelect = {
  id: true,
  orgId: true,
  relationId: true,
  requisitionId: true,
  companyId: true,
  status: true,
  position: true,
  startDate: true,
  expiresAt: true,
  sentAt: true,
  decidedAt: true,
  declineReasonCode: true,
  declineNote: true,
  createdById: true,
  decidedById: true,
  createdAt: true,
  updatedAt: true,
  relation: { select: { id: true, menteeId: true, mentorId: true, orgId: true, pipelineStatus: true } },
  company: { select: { id: true, name: true } },
  createdBy: { select: { id: true, fullName: true } },
  decidedBy: { select: { id: true, fullName: true } },
} satisfies Prisma.OfferSelect;

// Loads the offer and decides the caller's authorization in one place, so
// every handler below applies the exact same rule.
async function loadAuthorized(id: string, session: Session, admin: boolean) {
  const role = session.user.role;
  // Inside the caller's tenant only (#3588): `admin` below proves the
  // permission, not the org, and the tenant middleware is off in every
  // deployment. Another org's offer reads as missing — a 404, never a 403 that
  // would confirm the id.
  const offer = await prisma.offer.findFirst({ where: withinTenant({ id }, await tenantWhere(session)), select: baseSelect });
  if (!offer) return { offer: null, isOwnMenteeOffer: false, authorized: false };

  const isOwnMenteeOffer = role === 'MENTEE' && offer.relation.menteeId === session.user.id;
  const isOwnCompanyOffer = role === 'COMPANY' && !!session.user.companyId && offer.companyId === session.user.companyId;
  // A DRAFT is admin-internal staging — never visible outside ADMIN, even by
  // guessing its id, until it has actually been sent.
  const authorized =
    admin || ((isOwnMenteeOffer || isOwnCompanyOffer) && offer.status !== 'DRAFT');

  return { offer, isOwnMenteeOffer, authorized };
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withRequestScope(request, async () => {
    const { id } = await params;
    const gate = await requireRoleOrPermission(['MENTEE', 'COMPANY'], 'company.read', { request });
    if ('error' in gate) return gate.error;
    const { session, admin } = gate;
    const role = session.user.role;
    if (role === 'COMPANY' && !session.user.companyId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    return await withTenantScope(session, async () => {
      const { offer, isOwnMenteeOffer, authorized } = await loadAuthorized(id, session, admin);
      if (!offer) return NextResponse.json({ error: 'Offer not found' }, { status: 404 });
      if (!authorized) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

      let result: typeof offer & Partial<CompensationFields> & { compensationNote?: string | null; history?: unknown[]; requisitionTitle?: string | null } = offer;
      if (canSeeCompensation({ role, isOwnMenteeOffer })) {
        // The note AND the structured figures (#1851), from one list — a column
        // the list does not name is never read for anyone.
        // The frozen letter states the pay, so it rides the same rule (#1857).
        const withComp = await prisma.offer.findUnique({ where: { id }, select: { ...compensationSelect(), ...letterSelect() } });
        result = { ...offer, ...withComp };
      }
      if (admin) {
        // The click-to-accept record (#1857): ADMIN-only.
        const record = await prisma.offer.findUnique({ where: { id }, select: { acceptedIp: true, acceptedUserAgent: true } });
        result = { ...result, ...record };
      }

      if (offer.requisitionId) {
        const requisition = await prisma.requisition.findFirst({
          where: { id: offer.requisitionId, ...(offer.orgId ? { orgId: offer.orgId } : {}) },
          select: { title: true },
        });
        result = { ...result, requisitionTitle: requisition?.title ?? null };
      }

      // Timeline history — ADMIN only (it also reveals actor identities).
      if (admin) {
        const history = await prisma.auditLog.findMany({
          where: { targetId: id, action: { startsWith: 'offer.' } },
          orderBy: { createdAt: 'asc' },
          select: { id: true, action: true, detail: true, actorId: true, createdAt: true },
        });
        result = { ...result, history };
      }

      return NextResponse.json({ offer: result });
    });
  });
}

const editSchema = z.object({
  position: z.string().min(1).max(TEXT_LIMITS.offerPosition).optional(),
  requisitionId: z.string().max(100).nullable().optional(),
  companyId: z.string().nullable().optional(),
  startDate: dateText.nullable().optional(),
  compensationNote: z.string().max(2000).nullable().optional(),
  ...compensationInputShape,
  expiresAt: dateText.nullable().optional(),
});

const actionSchema = z.object({
  action: z.string().min(1),
  declineReasonCode: z.string().optional(),
  declineNote: z.string().max(1000).optional(),
});

// PATCH — either a field edit on a DRAFT offer (ADMIN only), or a state
// transition via { action }. Which one runs is decided by whether `action` is
// present in the body; both share the same load/authorize step above.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withRequestScope(request, async () => {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    // Placement write (#2364): every offer transition — edit, send, accept,
    // decline, withdraw — is refused for a vertical without 'placements'.
    const capGate = await requireCapability(session.user.orgId, 'placements');
    if (capGate) return capGate;
    // COMPANY never mutates an offer — read-only per #809.
    const gate = await requireRoleOrPermission(['MENTEE'], 'company.write', { request });
    if ('error' in gate) return gate.error;
    const { admin } = gate;
    const role = session.user.role;

    return await withTenantScope(session, async () => {
      const raw = await request.json().catch(() => null);
      if (!raw || typeof raw !== 'object') {
        return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
      }

      const { offer, isOwnMenteeOffer, authorized } = await loadAuthorized(id, session, admin);
      if (!offer) return NextResponse.json({ error: 'Offer not found' }, { status: 404 });
      if (!authorized) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

      if ('action' in raw) {
        const parsed = actionSchema.safeParse(raw);
        if (!parsed.success) {
          return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
        }
        const { action: actionStr, declineReasonCode, declineNote } = parsed.data;
        if (!isOfferAction(actionStr)) {
          return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
        }
        if (
          !canPerformAction({
            role,
            isOwnMenteeOffer,
            currentStatus: offer.status,
            action: actionStr,
          })
        ) {
          return NextResponse.json({ error: 'Invalid transition' }, { status: 400 });
        }

        if (actionStr === 'decline') {
          if (!declineReasonCode || !isDeclineReasonCode(declineReasonCode)) {
            return NextResponse.json({ error: 'A valid declineReasonCode is required' }, { status: 400 });
          }
        }

        // "Decide by" a day that is over would reach the candidate and expire
        // the same night. A draft can lie long enough for that.
        if (actionStr === 'send' && offer.expiresAt && offer.expiresAt < startOfUtcDay(new Date())) {
          return NextResponse.json({ error: 'The decide-by date has passed', code: 'offer_expiry_past' }, { status: 400 });
        }

        const { to } = transitionForAction(actionStr);
        const now = new Date();
        const data: Prisma.OfferUncheckedUpdateInput = { status: to };
        if (actionStr === 'send') {
          data.sentAt = now;
          // Freeze the letter as the candidate will read it (#1857): from here
          // on the snapshot, not the template, is what was offered. Rendered
          // from the DRAFT the checks above saw; the guarded flip below means a
          // send that loses the race writes nothing.
          const letter = await renderLetterForOffer(id);
          data.letterSnapshot = letter.markdown;
          data.letterLocale = letter.locale;
        }
        if (actionStr === 'accept' || actionStr === 'decline') {
          data.decidedAt = now;
          data.decidedById = session.user.id;
        }
        if (actionStr === 'accept') {
          // A click-to-accept record (#1857) — when (decidedAt), from where and
          // with what. NOT a qualified electronic signature.
          data.acceptedIp = clientIp(request).slice(0, 64);
          data.acceptedUserAgent = (request.headers.get('user-agent') ?? '').slice(0, 512) || null;
        }
        if (actionStr === 'decline') {
          data.declineReasonCode = declineReasonCode;
          data.declineNote = declineNote?.trim() || null;
        }
        if (actionStr === 'withdraw') data.decidedAt = now;

        // One transaction: the guarded status flip, and — for an acceptance — the
        // seat it takes in the requisition (#1411/#1854) and the candidate's
        // application for that requisition reaching HIRED (#1854). The flip is
        // conditional on the status the checks above saw, so two concurrent
        // requests cannot both move the same offer; the loser gets a 409, not a
        // second write.
        const outcome = await stageTransaction(async (tx) => {
          const flip = await tx.offer.updateMany({ where: { id, status: offer.status }, data });
          if (flip.count === 0) return null;
          const count: RequisitionCount =
            actionStr === 'accept' ? await applyAcceptedOffer(tx, offer, now) : { outcome: 'none' };
          const at = offer.requisitionId ? { requisitionId: offer.requisitionId, menteeId: offer.relation.menteeId, now } : null;
          const hired = actionStr === 'accept' && at ? await advanceApplicationOnAcceptedOffer(tx, at) : null;
          const offered = actionStr === 'send' && at ? await advanceApplicationOnSentOffer(tx, { ...at, actorId: session.user.id }) : null;
          return { count, hired, offered };
        });
        if (!outcome) {
          return NextResponse.json({ error: 'Offer changed meanwhile', code: 'offer_changed' }, { status: 409 });
        }
        const updated = await prisma.offer.findUniqueOrThrow({ where: { id }, select: baseSelect });

        await prisma.auditLog.create({
          data: {
            actorId: session.user.id,
            action: `offer.${actionStr}`,
            targetId: id,
            orgId: resolveOrgId(session),
            detail:
              actionStr === 'decline'
                ? `reason ${declineReasonCode}`
                : [requisitionCountDetail(outcome.count), outcome.hired && `application ${outcome.hired.applicationId} ${outcome.hired.fromStage} → HIRED`,
                    outcome.offered && `application ${outcome.offered.applicationId} ${outcome.offered.fromStage} → OFFER`]
                    .filter(Boolean)
                    .join('; ') || undefined,
          },
        });
        await logActivity({
          action: `offer.${actionStr}`,
          actorId: session.user.id,
          actorEmail: session.user.email ?? null,
          targetType: 'offer',
          targetId: id,
        });

        if (actionStr === 'send') await notifyOfferSent(id);
        if (actionStr === 'accept') await notifyOfferDecided(id, 'ACCEPTED');
        // Opt-in (#2658): move the relation to the hired stage through the shared
        // stage write path. After the commit and never able to fail the
        // acceptance; every skip is logged with its reason.
        if (actionStr === 'accept') {
          try {
            await advanceOnAcceptedOffer(offer);
          } catch (e) {
            logger.error('offer.auto_advance_failed', { offerId: id, error: e instanceof Error ? e.name : 'unknown' });
          }
          // Hired before the offer was accepted: the ledger row learns its offer.
          await correctPlacements([offer.relationId]);
        }
        if (actionStr === 'decline') await notifyOfferDecided(id, 'DECLINED');
        if (actionStr === 'withdraw') await notifyOfferWithdrawn(id, session.user.id);

        // On the bus (#1998), after the commit: one event per action, and the
        // acceptance that took the requisition's last seat fills it.
        const subject = { id, orgId: offer.orgId, requisitionId: offer.requisitionId, menteeId: offer.relation.menteeId };
        const actor = { id: session.user.id, type: 'user' as const };
        const eventName = ({ send: 'offer.sent', withdraw: 'offer.withdrawn', accept: 'offer.accepted', decline: 'offer.declined' } as const)[actionStr];
        await raiseOfferEvent(eventName, subject, actor);
        if (outcome.count.outcome === 'counted' && outcome.count.nowFilled) {
          await emit('requisition.filled', { requisitionId: outcome.count.requisitionId, offerId: id }, { orgId: offer.orgId, actor });
        }

        return NextResponse.json({ offer: updated });
      }

      // Field edit — ADMIN only, and only while still a DRAFT (once sent, the
      // offer the mentee saw must not silently change under them).
      if (!admin) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
      if (offer.status !== 'DRAFT') {
        return NextResponse.json({ error: 'Only a draft offer can be edited' }, { status: 400 });
      }
      const parsed = editSchema.safeParse(raw);
      if (!parsed.success) {
        return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
      }
      const { position, requisitionId, companyId, startDate, compensationNote, expiresAt } = parsed.data;
      const normalizedRequisitionId = requisitionId || null;
      const effectiveCompanyId = companyId !== undefined ? companyId : offer.companyId;
      if (companyId) {
        // A company of another org reads as not found (#3588).
        const company = await prisma.company.findFirst({ where: withinTenant({ id: companyId }, await tenantWhere(session)), select: { id: true } });
        if (!company) return NextResponse.json({ error: 'Company not found' }, { status: 404 });
      }
      if (requisitionId !== undefined || companyId !== undefined) {
        const validation = await validateOfferRequisition(
          requisitionId !== undefined ? normalizedRequisitionId : offer.requisitionId,
          offer.orgId,
          effectiveCompanyId,
        );
        if (!validation.ok) {
          return NextResponse.json(
            { error: validation.code === 'requisition_not_found' ? 'Requisition not found' : 'Requisition belongs to another company', code: validation.code },
            { status: validation.status },
          );
        }
      }
      // The structured figures are validated as a SET against what is stored
      // (#1851): a PATCH that sends only `basePeriod: null` while an amount is
      // on the row would leave the amount meaningless, so the merge is checked,
      // not the patch.
      const compensationPatch = pickCompensationInput(parsed.data);
      const data: Prisma.OfferUncheckedUpdateManyInput = {};
      if (Object.keys(compensationPatch).length > 0) {
        const { compensationNote: _note, ...current } = await prisma.offer.findUniqueOrThrow({ where: { id }, select: compensationSelect() });
        void _note;
        const merged = mergeCompensation(current, compensationPatch);
        const compensationProblem = validateCompensation(merged);
        if (compensationProblem) {
          return NextResponse.json({ error: 'Invalid compensation', code: compensationProblem }, { status: 400 });
        }
        Object.assign(data, merged);
      }
      if (position !== undefined) data.position = position;
      if (requisitionId !== undefined) data.requisitionId = normalizedRequisitionId;
      if (companyId !== undefined) data.companyId = companyId;
      if (startDate !== undefined) data.startDate = startDate ? new Date(startDate) : null;
      if (compensationNote !== undefined) data.compensationNote = compensationNote;
      if (expiresAt !== undefined) data.expiresAt = expiresAt ? new Date(expiresAt) : null;

      // Still a draft at the moment of the write: an offer sent from another tab
      // is a promise, and its terms no longer change. `updatedAt` keeps an empty
      // edit from counting as zero rows.
      const { count } = await prisma.offer.updateMany({ where: withinTenant({ id, status: 'DRAFT' }, await tenantWhere(session)), data: { ...data, updatedAt: new Date() } });
      if (count === 0) return NextResponse.json({ error: 'Offer changed meanwhile', code: 'offer_changed' }, { status: 409 });
      const updated = await prisma.offer.findUniqueOrThrow({ where: { id }, select: { ...baseSelect, ...compensationSelect() } });
      return NextResponse.json({ offer: updated });
    });
  });
}

// DELETE — discard a DRAFT (ADMIN only). Nobody outside the admin team has seen
// it. Once sent an offer is history: it is withdrawn, never removed.
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withRequestScope(request, async () => {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const capGate = await requireCapability(session.user.orgId, 'placements');
    if (capGate) return capGate;
    const gate = await requirePermission('company.write', { request });
    if ('error' in gate) return gate.error;

    return await withTenantScope(session, async () => {
      const { offer } = await loadAuthorized(id, session, true);
      if (!offer) return NextResponse.json({ error: 'Offer not found' }, { status: 404 });
      if (offer.status !== 'DRAFT') return NextResponse.json({ error: 'Only a draft offer can be deleted', code: 'offer_not_draft' }, { status: 400 });
      const { count } = await prisma.offer.deleteMany({ where: withinTenant({ id, status: 'DRAFT' }, await tenantWhere(session)) });
      if (count === 0) return NextResponse.json({ error: 'Offer changed meanwhile', code: 'offer_changed' }, { status: 409 });
      await prisma.auditLog.create({
        data: { actorId: session.user.id, action: 'offer.discard', targetId: id, orgId: resolveOrgId(session), detail: `draft for relation ${offer.relationId}` },
      });
      await logActivity({
        action: 'offer.discard', actorId: session.user.id, actorEmail: session.user.email ?? null,
        targetType: 'user', targetId: offer.relation.menteeId,
      });
      return NextResponse.json({ ok: true });
    });
  });
}
