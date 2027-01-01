import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { applicationsWithEndedOffer } from '@/lib/endedOffers';
import { openApplicationsOfHired } from '@/lib/hiredElsewhere';
import { interviewsWithoutResult } from '@/lib/interviewsHeld';
import { startOfUtcDay } from '@/lib/calendarDay';
import { panelsMissingScores, panelsToDecide } from '@/lib/panelsToDecide';
import { blindLabel, isBlindFor } from '@/lib/blindReview';
import { requirePermission } from '@/lib/authz';
import { CLOSED_ROLE_STATUSES, LEFT_OPEN_STAGES } from '@/lib/applications';
import { prisma } from '@/lib/prisma';
import { ATTRIBUTION_UNSTATED, UNSTATED_PLACEMENT_WHERE } from '@/lib/placementQuery';
import { withTenantScope } from '@/lib/orgContext';
import { withRequestScope } from '@/lib/requestContext';
import { requireCapability } from '@/lib/capabilityGate';
import { resolveOrgId } from '@/lib/orgScope';
import { resolveSetting, resolveSettingRaw } from '@/lib/settingsResolver';
import { settingsOrgOf } from '@/lib/settingsOrg';
import {
  ACCEPTANCE_WINDOW_DAYS,
  HIRING_QUEUE_ALL, HIRING_QUEUE_TAKE,
  OFFER_EXPIRY_WINDOW_DAYS,
  acceptanceRate,
  daysAgo,
  daysAhead,
  monthStartUtc,
  stallDays,
  wholeDaysBetween,
  type HiringQueue,
} from '@/lib/hiringQueues';

// GET — the hiring queues a programme owner works through each morning
// (#1874), plus the header numbers. ADMIN only, tenant-scoped.
//
// Every queue is ONE bounded query with `take` and a `count()` over the same
// `where` — the page costs a constant number of queries whatever the tenant's
// size, and nothing is read whole and filtered in JavaScript (#1436, #1438).
// Nothing is cached in a stored field; every number is computed here.
//
//   awaitingDecision     InterviewRequest PENDING, oldest first
//   toSchedule           InterviewRequest APPROVED with no time yet, oldest decision first
//   scoresMissing        an interview more than a day ago, and an interviewer has not scored it
//   panelsToDecide       a finished interview panel without an outcome (src/lib/panelsToDecide.ts)
//   interviewsHeld       an interview without a panel took place, and nobody said what came of it (src/lib/interviewsHeld.ts)
//   contactRequests      a company asked to write to a candidate (#1394), nobody answered
//   offersEnded          an open application whose last offer was declined, lapsed or withdrawn (src/lib/endedOffers.ts)
//   hiredElsewhere       somebody hired for one role, with older applications still open (src/lib/hiredElsewhere.ts)
//   closedRoles          a role filled or cancelled with applicants still unanswered
//   stalledApplications  an open Application whose latest ApplicationEvent is
//                        older than `hiringStallDays` (the clock is derived
//                        from the events, #1828 — terminal stages never appear,
//                        because only status ACTIVE is open); one left on a
//                        closed role, after an interview or an ended offer, or of somebody
//                        hired elsewhere is counted there instead
//   offersExpiring       Offer SENT with expiresAt in the next 7 days, soonest first
//   startPassed          Requisition OPEN with a seat left whose start day is over
//   emptyRoles           Requisition OPEN with a seat left and no open application
//   unstatedHires        ledger rows nobody answered "how was the job found?" for
export async function GET(request: Request) {
  return withRequestScope(request, async () => {
    const gate = await requirePermission('company.read', { request });
    if ('error' in gate) return gate.error;
    const { session } = gate;
    const capGate = await requireCapability(session.user.orgId, 'placements');
    if (capGate) return capGate;
    const orgId = resolveOrgId(session);
    // The sidebar badge asks on every admin page. An admin with no organization
    // (a platform admin) has no hiring desk, so there is nothing to act on —
    // answered as zero rather than as a failed request on every navigation
    // (e2e/analytics-gate-no-probe.spec.ts). The desk itself still refuses.
    if (!orgId && new URL(request.url).searchParams.get('summary') === '1') {
      return NextResponse.json({ actionable: 0 });
    }
    if (!orgId) return NextResponse.json({ error: 'Organization is required', code: 'organization_required' }, { status: 403 });

    return withTenantScope(session, async () => {
      const now = new Date();
      const stall = stallDays(await resolveSettingRaw('hiringStallDays', { orgId: await settingsOrgOf(session) }));
      const stallCutoff = daysAgo(now, stall);

      const pendingWhere: Prisma.InterviewRequestWhereInput = { orgId, status: 'PENDING' };
      const toScheduleWhere: Prisma.InterviewRequestWhereInput = { orgId, status: 'APPROVED' };
      const contactWhere: Prisma.CandidateOutreachWhereInput = { orgId, status: 'PENDING' };
      const stalledWhere: Prisma.ApplicationWhereInput = {
        orgId,
        status: 'ACTIVE',
        createdAt: { lt: stallCutoff },
        events: { none: { createdAt: { gte: stallCutoff } } },
        NOT: { stage: { in: [...LEFT_OPEN_STAGES] }, requisition: { status: { in: [...CLOSED_ROLE_STATUSES] } } },
      };
      const leftOpen: Prisma.ApplicationWhereInput = { orgId, stage: { in: [...LEFT_OPEN_STAGES] } };
      const closedWhere: Prisma.RequisitionWhereInput = { orgId, status: { in: [...CLOSED_ROLE_STATUSES] }, applications: { some: leftOpen } };
      // Offer is in TENANT_MODELS, but the middleware scopes only under
      // MT_ENFORCE_ISOLATION; the desk is one tenant's work list either way, so
      // every offer read here names the org like the other three queues.
      // Left alone for a day: nobody is still writing it, and the candidate has not seen it.
      const draftWhere: Prisma.OfferWhereInput = { orgId, status: 'DRAFT', updatedAt: { lt: daysAgo(now, 1) } };
      const expiringWhere: Prisma.OfferWhereInput = { orgId, status: 'SENT', expiresAt: { gte: startOfUtcDay(now), lte: daysAhead(now, OFFER_EXPIRY_WINDOW_DAYS) } };
      const emptyWhere: Prisma.RequisitionWhereInput = {
        orgId,
        status: 'OPEN',
        filled: { lt: prisma.requisition.fields.openings },
        applications: { none: { status: 'ACTIVE' } },
      };

      const lateWhere: Prisma.RequisitionWhereInput = {
        orgId, status: 'OPEN', filled: { lt: prisma.requisition.fields.openings }, startDate: { lt: startOfUtcDay(now) },
      };

      const unstatedWhere: Prisma.PlacementWhereInput = { orgId, reversedAt: null, ...UNSTATED_PLACEMENT_WHERE };

      // The sidebar badge (#1874) wants only the actionable sum, not the desk.
      if (new URL(request.url).searchParams.get('summary') === '1') {
        const [pendingCount, toScheduleCount, contactCount, expiringCount, undecided, unscored, ended, held] = await Promise.all([
          prisma.interviewRequest.count({ where: pendingWhere }),
          prisma.interviewRequest.count({ where: toScheduleWhere }),
          prisma.candidateOutreach.count({ where: contactWhere }),
          prisma.offer.count({ where: expiringWhere }),
          panelsToDecide(orgId),
          panelsMissingScores(orgId, now),
          applicationsWithEndedOffer(orgId),
          interviewsWithoutResult(orgId, now),
        ]);
        return NextResponse.json({ actionable: pendingCount + toScheduleCount + contactCount + expiringCount + undecided.length + unscored.length + ended.length + held.length });
      }

      // One queue on request in full: these have no list of their own to link to.
      const all = new URL(request.url).searchParams.get('all');
      const takeOf = (queue: HiringQueue) => (all === queue ? HIRING_QUEUE_ALL : HIRING_QUEUE_TAKE);

      const [undecided, unscored, endedOffers, afterHire, heldAll] = await Promise.all([
        panelsToDecide(orgId), panelsMissingScores(orgId, now), applicationsWithEndedOffer(orgId), openApplicationsOfHired(orgId), interviewsWithoutResult(orgId, now),
      ]);
      const hiredIds = new Set(afterHire.map((a) => a.id));
      const ended = endedOffers.filter((a) => !hiredIds.has(a.id));
      const endedIds = new Set(ended.map((a) => a.id));
      const held = heldAll.filter((a) => !hiredIds.has(a.id) && !endedIds.has(a.id));
      const heldShown = held.slice(0, takeOf('interviewsHeld'));
      const hired = [...Map.groupBy(afterHire, (a) => a.menteeId)].map(([menteeId, open]) => ({ menteeId, hiredAt: open[0].hiredAt, open: open.length }));
      const hiredShown = hired.slice(0, takeOf('hiredElsewhere'));
      const elsewhere = [...hiredIds, ...endedIds, ...held.map((a) => a.id)];
      if (elsewhere.length > 0) stalledWhere.id = { notIn: elsewhere };
      const endedShown = ended.slice(0, takeOf('offersEnded'));
      const unscoredShown = unscored.slice(0, HIRING_QUEUE_TAKE);
      const undecidedShown = undecided.slice(0, HIRING_QUEUE_TAKE);

      const [
        pending, pendingTotal, toSchedule, toScheduleTotal, panels, contacts, contactsTotal, stalled, stalledTotal, expiring, expiringTotal, empty, emptyTotal,
        openRoles, hiresThisMonth, offersOutstanding, decided, unstated, unstatedTotal, closed, closedTotal, shownApplications, late, lateTotal, drafts, draftsTotal,
      ] = await Promise.all([
        prisma.interviewRequest.findMany({
          where: pendingWhere,
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: HIRING_QUEUE_TAKE,
          select: {
            id: true, createdAt: true,
            mentee: { select: { id: true, fullName: true } },
            requisition: { select: { id: true, title: true } },
            company: { select: { id: true, name: true } },
          },
        }),
        prisma.interviewRequest.count({ where: pendingWhere }),
        prisma.interviewRequest.findMany({
          where: toScheduleWhere,
          orderBy: [{ decidedAt: 'asc' }, { id: 'asc' }],
          take: HIRING_QUEUE_TAKE,
          select: {
            id: true, createdAt: true, decidedAt: true,
            mentee: { select: { fullName: true } },
            requisition: { select: { title: true } },
            company: { select: { name: true } },
          },
        }),
        prisma.interviewRequest.count({ where: { ...toScheduleWhere, orgId } }),
        prisma.interviewPanel.findMany({
          where: { orgId, id: { in: [...undecidedShown, ...unscoredShown].map((p) => p.id) } },
          select: {
            id: true, title: true, subjectId: true,
            members: { where: { userId: session.user.id }, select: { id: true } },
            scorecards: { where: { authorId: session.user.id, submittedAt: { not: null } }, select: { id: true } },
          },
        }),
        prisma.candidateOutreach.findMany({
          where: contactWhere,
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: takeOf('contactRequests'),
          select: { id: true, createdAt: true, mentee: { select: { id: true, fullName: true } }, company: { select: { name: true } } },
        }),
        prisma.candidateOutreach.count({ where: contactWhere }),
        prisma.application.findMany({
          where: stalledWhere,
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: takeOf('stalledApplications'),
          select: {
            id: true, stage: true, createdAt: true,
            mentee: { select: { id: true, fullName: true } },
            requisition: { select: { id: true, title: true } },
            events: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } },
          },
        }),
        prisma.application.count({ where: stalledWhere }),
        prisma.offer.findMany({
          where: expiringWhere,
          orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
          take: HIRING_QUEUE_TAKE,
          select: {
            id: true, position: true, expiresAt: true,
            company: { select: { id: true, name: true } },
            relation: { select: { mentee: { select: { id: true, fullName: true } } } },
          },
        }),
        prisma.offer.count({ where: expiringWhere }),
        prisma.requisition.findMany({
          where: emptyWhere,
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: takeOf('emptyRoles'),
          select: { id: true, title: true, openings: true, filled: true, createdAt: true, company: { select: { id: true, name: true } } },
        }),
        prisma.requisition.count({ where: emptyWhere }),
        prisma.requisition.count({ where: { orgId, status: 'OPEN' } }),
        prisma.application.count({ where: { orgId, status: 'HIRED', decidedAt: { gte: monthStartUtc(now) } } }),
        prisma.offer.count({ where: { orgId, status: 'SENT' } }),
        prisma.offer.groupBy({
          by: ['status'],
          where: { orgId, status: { in: ['ACCEPTED', 'DECLINED', 'EXPIRED'] }, decidedAt: { gte: daysAgo(now, ACCEPTANCE_WINDOW_DAYS) } },
          _count: { _all: true },
        }),
        // Newest first: the one somebody still remembers the answer to.
        prisma.placement.findMany({
          where: unstatedWhere,
          orderBy: [{ placedAt: 'desc' }, { id: 'asc' }],
          take: HIRING_QUEUE_TAKE,
          select: { id: true, placedAt: true, mentee: { select: { fullName: true } }, company: { select: { name: true } } },
        }),
        prisma.placement.count({ where: unstatedWhere }),
        prisma.requisition.findMany({
          where: closedWhere,
          orderBy: [{ closedAt: 'asc' }, { id: 'asc' }],
          take: takeOf('closedRoles'),
          select: { id: true, title: true, closedAt: true, updatedAt: true, company: { select: { name: true } }, _count: { select: { applications: { where: leftOpen } } } },
        }),
        prisma.requisition.count({ where: closedWhere }),
        prisma.application.findMany({
          where: { orgId, id: { in: [...endedShown, ...heldShown].map((a) => a.id) } },
          select: { id: true, mentee: { select: { id: true, fullName: true } }, requisition: { select: { id: true, title: true, company: { select: { name: true } } } } },
        }),
        prisma.requisition.findMany({
          where: lateWhere,
          orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
          take: takeOf('startPassed'),
          select: { id: true, title: true, startDate: true, company: { select: { name: true } } },
        }),
        prisma.requisition.count({ where: lateWhere }),
        prisma.offer.findMany({
          where: draftWhere,
          orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
          take: takeOf('offerDrafts'),
          select: { id: true, position: true, updatedAt: true, company: { select: { name: true } }, relation: { select: { mentee: { select: { id: true, fullName: true } } } } },
        }),
        prisma.offer.count({ where: draftWhere }),
      ]);

      // A panel keeps its candidate as a bare id.
      const subjects = await prisma.user.findMany({
        where: { orgId, id: { in: [...panels.map((p) => p.subjectId), ...hiredShown.map((h) => h.menteeId)] } },
        select: { id: true, fullName: true },
      });
      const subjectOf = new Map(subjects.map((s) => [s.id, s.fullName]));
      // Blind review (#819): an interviewer who never scored a closed panel sees its label, as on the panel.
      const blindEnabled = await resolveSetting('blindReview', { orgId: await settingsOrgOf(session) });
      const panelOf = new Map(panels.map((p) => {
        const blind = isBlindFor({ enabled: blindEnabled, viewerIsMember: p.members.length > 0, viewerSubmitted: p.scorecards.length > 0 });
        return [p.id, { title: p.title, candidate: blind ? `#${blindLabel(p.subjectId)}` : subjectOf.get(p.subjectId) ?? '' }];
      }));

      const decidedBy = (status: string) => decided.find((g) => g.status === status)?._count._all ?? 0;

      return NextResponse.json({
        stallDays: stall,
        header: {
          openRoles,
          hiresThisMonth,
          offersOutstanding,
          acceptanceRate: acceptanceRate(decidedBy('ACCEPTED'), decidedBy('DECLINED'), decidedBy('EXPIRED')),
        },
        queues: {
          awaitingDecision: {
            total: pendingTotal,
            items: pending.map((r) => ({
              id: r.id,
              candidate: r.mentee.fullName,
              requisition: r.requisition.title,
              company: r.company.name,
              daysWaiting: wholeDaysBetween(r.createdAt, now),
              href: '/admin/interview-requests?status=PENDING',
            })),
          },
          toSchedule: {
            total: toScheduleTotal,
            items: toSchedule.map((r) => ({
              id: r.id,
              candidate: r.mentee.fullName,
              requisition: r.requisition.title,
              company: r.company.name,
              daysWaiting: wholeDaysBetween(r.decidedAt ?? r.createdAt, now),
              href: '/admin/interview-requests?status=APPROVED',
            })),
          },
          scoresMissing: {
            total: unscored.length,
            items: unscoredShown.map(({ id, since, missing }) => ({
              id,
              candidate: panelOf.get(id)?.candidate ?? '',
              panel: panelOf.get(id)?.title ?? null,
              missing,
              daysWaiting: wholeDaysBetween(since, now),
              href: `/interviews/${id}`,
            })),
          },
          panelsToDecide: {
            total: undecided.length,
            items: undecidedShown.map(({ id, readyAt }) => ({
              id,
              candidate: panelOf.get(id)?.candidate ?? '',
              panel: panelOf.get(id)?.title ?? null,
              daysWaiting: wholeDaysBetween(readyAt, now),
              href: `/interviews/${id}`,
            })),
          },
          interviewsHeld: {
            total: held.length,
            items: heldShown.flatMap(({ id, heldAt }) => {
              const a = shownApplications.find((row) => row.id === id);
              return a ? [{
                id,
                candidate: a.mentee.fullName,
                requisition: a.requisition.title,
                company: a.requisition.company.name,
                daysWaiting: wholeDaysBetween(heldAt, now),
                href: `/admin/requisitions/${a.requisition.id}`,
              }] : [];
            }),
          },
          contactRequests: {
            total: contactsTotal,
            items: contacts.map((c) => ({
              id: c.id,
              candidate: c.mentee.fullName,
              company: c.company.name,
              daysWaiting: wholeDaysBetween(c.createdAt, now),
              href: `/admin/candidates/${c.mentee.id}`,
            })),
          },
          offerDrafts: {
            total: draftsTotal,
            items: drafts.map((o) => ({
              id: o.id,
              candidate: o.relation.mentee.fullName,
              position: o.position,
              company: o.company?.name ?? null,
              daysWaiting: wholeDaysBetween(o.updatedAt, now),
              href: `/admin/candidates/${o.relation.mentee.id}#offers`,
            })),
          },
          offersEnded: {
            total: ended.length,
            items: endedShown.flatMap(({ id, offerStatus, position, endedAt }) => {
              const mentee = shownApplications.find((a) => a.id === id)?.mentee;
              return mentee ? [{
                id,
                candidate: mentee.fullName,
                position,
                offerStatus,
                daysWaiting: wholeDaysBetween(endedAt, now),
                href: `/admin/candidates/${mentee.id}#offers`,
              }] : [];
            }),
          },
          hiredElsewhere: {
            total: hired.length,
            items: hiredShown.map((h) => ({
              id: h.menteeId,
              candidate: subjectOf.get(h.menteeId) ?? '',
              leftOpen: h.open,
              daysWaiting: wholeDaysBetween(h.hiredAt, now),
              href: `/admin/candidates/${h.menteeId}`,
            })),
          },
          closedRoles: {
            total: closedTotal,
            items: closed.map((q) => ({
              id: q.id,
              requisition: q.title,
              company: q.company.name,
              leftOpen: q._count.applications,
              daysWaiting: wholeDaysBetween(q.closedAt ?? q.updatedAt, now),
              href: `/admin/requisitions/${q.id}`,
            })),
          },
          stalledApplications: {
            total: stalledTotal,
            items: stalled.map((a) => ({
              id: a.id,
              candidate: a.mentee.fullName,
              requisition: a.requisition.title,
              stage: a.stage,
              daysWaiting: wholeDaysBetween(a.events[0]?.createdAt ?? a.createdAt, now),
              href: `/admin/candidates/${a.mentee.id}`,
            })),
          },
          offersExpiring: {
            total: expiringTotal,
            items: expiring.map((o) => ({
              id: o.id,
              candidate: o.relation.mentee.fullName,
              position: o.position,
              company: o.company?.name ?? null,
              expiresAt: o.expiresAt,
              href: `/admin/offers?status=SENT&expiringWithinDays=${OFFER_EXPIRY_WINDOW_DAYS}`,
            })),
          },
          startPassed: {
            total: lateTotal,
            items: late.map((q) => ({
              id: q.id,
              requisition: q.title,
              company: q.company.name,
              startDate: q.startDate,
              href: `/admin/requisitions?search=${encodeURIComponent(q.title)}`,
            })),
          },
          emptyRoles: {
            total: emptyTotal,
            items: empty.map((q) => ({
              id: q.id,
              requisition: q.title,
              company: q.company.name,
              openings: q.openings,
              filled: q.filled,
              daysWaiting: wholeDaysBetween(q.createdAt, now),
              href: `/admin/requisitions/${q.id}`,
            })),
          },
          unstatedHires: {
            total: unstatedTotal,
            items: unstated.map((p) => ({
              id: p.id,
              candidate: p.mentee.fullName,
              company: p.company?.name ?? null,
              placedAt: p.placedAt,
              href: `/admin/placements?attribution=${ATTRIBUTION_UNSTATED}`,
            })),
          },
        },
      });
    });
  });
}
