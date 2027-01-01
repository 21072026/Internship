import { NextResponse } from 'next/server';
import { z } from 'zod';
import { relationScheduleFields } from '@/lib/relationSchedule';
import { MATCH_DECISION_NOTE_MAX } from '@/lib/matching/decisionRule';
import { getLocale } from '@/i18n/server';
import { callOffPairMeetings } from '@/lib/pairMeetings';
import { prisma } from '@/lib/prisma';
import { decideMentorshipRequest } from '@/lib/mentorshipDecision';
import { withTenantScope } from '@/lib/orgContext';
import { requireCapability } from '@/lib/capabilityGate';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { ENDED_REMATCHED } from '@/lib/relationLifecycle';
import { requirePermission } from '@/lib/authz';
import { capRows, readListLimit } from '@/lib/listLimit';

// Admin queue for mentee mentorship requests (#590): list PENDING requests,
// approve (pick a mentor → MentorshipRelation) or reject. The mentee is
// notified of the decision either way.
//
// Re-match requests (#1801) share this queue and are sorted to the top: the
// mentee is sitting in a pairing they have said is not working, so they are the
// time-sensitive ones. This handler is THE ONLY read path that returns
// `rematchReason`/`rematchNote`, and it is ADMIN-only — the mentee's words about
// their mentor never reach that mentor, not through the incoming mentor's inbox
// (which filters re-matches out) and not through any mail.

/** Window the programme-health counts below are computed over. */
const REMATCH_STATS_DAYS = 90;

export async function GET(request: Request) {
  const gate = await requirePermission('program.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  // Mentorship requests only exist in a vertical with mentors (#2351): closed,
  // reads included, for every other one.
  const capabilityRefusal = await requireCapability(session.user.orgId, 'mentorship');
  if (capabilityRefusal) return capabilityRefusal;
  return await withTenantScope(session, async () => {
  const statusParam = new URL(request.url).searchParams.get('status');
  const status =
    statusParam === 'APPROVED' || statusParam === 'REJECTED' || statusParam === 'CANCELLED' || statusParam === 'EXPIRED'
      ? statusParam
      : 'PENDING';
  const since = new Date(Date.now() - REMATCH_STATS_DAYS * 24 * 60 * 60 * 1000);
  // Hand-written tenant filter (#2542): withTenantScope() is dormant while
  // MT_ENFORCE_ISOLATION is off. A request belongs to its mentee's org; the
  // relation counts carry their own orgId.
  const tenant = await tenantWhere(session);
  const menteeInTenant = { mentee: { is: withinTenant({}, tenant) } };

  const limit = readListLimit(request, 50);
  const [found, rematched, endedTotal, byReason] = await Promise.all([
    prisma.mentorshipRequest.findMany({
      where: { status, ...menteeInTenant },
      orderBy: { createdAt: 'asc' },
      take: limit + 1,
      select: {
        id: true,
        status: true,
        message: true,
        targetPosition: true,
        preferredField: true,
        preferredLanguages: true,
        preferredMentor: { select: { id: true, fullName: true } },
        createdAt: true,
        // The countdown (#1775) and, for a withdrawn request, why.
        expiresAt: true,
        cancelReason: true,
        mentee: { select: { id: true, fullName: true, email: true, university: true, skills: true } },
        // Re-match payload — admins only, see the header comment.
        replacesRelationId: true,
        rematchReason: true,
        rematchNote: true,
        replacesRelation: {
          select: { id: true, startDate: true, mentor: { select: { id: true, fullName: true } } },
        },
      },
    }),
    // Programme health (#1801): a re-match is a signal worth counting, not an
    // embarrassment to hide — so it is reported next to the closures rather
    // than folded into them. ENDED_REMATCHED is never a completion.
    prisma.mentorshipRelation.count({
      where: withinTenant({ lifecycleState: ENDED_REMATCHED, completedAt: { gte: since } }, tenant),
    }),
    prisma.mentorshipRelation.count({
      where: withinTenant({ status: 'COMPLETED' as const, completedAt: { gte: since } }, tenant),
    }),
    prisma.mentorshipRequest.groupBy({
      by: ['rematchReason'],
      where: { rematchReason: { not: null }, createdAt: { gte: since }, ...menteeInTenant },
      _count: { _all: true },
    }),
  ]);

  const { rows: requests, hasMore } = capRows(found, limit);
  // Re-matches first, then oldest-first inside each group (the queue's existing
  // order). Done here rather than in `orderBy` because "rows with a non-null
  // column first" is not expressible without relying on how MySQL sorts NULLs.
  const sorted = [...requests].sort((a, b) => {
    const rank = Number(!!b.replacesRelationId) - Number(!!a.replacesRelationId);
    return rank !== 0 ? rank : a.createdAt.getTime() - b.createdAt.getTime();
  });

  return NextResponse.json({
    requests: sorted,
    hasMore,
    rematchStats: {
      days: REMATCH_STATS_DAYS,
      rematched,
      // Everything that ended in the window, re-matches included — the
      // denominator of the rate the admin sees.
      ended: endedTotal,
      byReason: Object.fromEntries(
        byReason.map((row) => [row.rematchReason as string, row._count._all])
      ),
    },
  });
  });
}

const decideSchema = z.object({
  requestId: z.string().min(1),
  action: z.enum(['approve', 'reject', 'cancel']),
  mentorId: z.string().min(1).optional(),
  // The audit record (#1789): the suggestion batch the admin was shown (the
  // server reads its rows) and the admin's own note on why this mentor.
  suggestionBatchId: z.string().min(1).max(64).optional(),
  decisionNote: z.string().max(MATCH_DECISION_NOTE_MAX).optional(),
  // Required for 'cancel' (#1775) — checked in decideMentorshipRequest.
  reason: z.string().max(500).optional(),
  // Re-match only: also call off the replaced pair's meetings still to come.
  cancelMeetings: z.boolean().optional(),
  // The agreed duration and rhythm (#1784), all optional.
  ...relationScheduleFields,
});

// PUT — decide a request. Approving requires a mentorId and creates the
// MentorshipRelation (unless the mentee got one in the meantime).
export async function PUT(request: Request) {
  const gate = await requirePermission('relation.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  // Mentorship requests only exist in a vertical with mentors (#2351): closed,
  // reads included, for every other one.
  const capabilityRefusal = await requireCapability(session.user.orgId, 'mentorship');
  if (capabilityRefusal) return capabilityRefusal;

  return await withTenantScope(session, async () => {
  const parsed = decideSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  const { requestId, action, mentorId, suggestionBatchId, decisionNote, reason, cancelMeetings, expectedEndDate, durationMonths, expectedMeetingIntervalWeeks } = parsed.data;

  // The request and the chosen mentor must both be in the caller's tenant; a
  // foreign id reads as not found, never as "exists" (#2542).
  const tenant = await tenantWhere(session);
  const inTenant = await prisma.mentorshipRequest.findFirst({
    where: { id: requestId, mentee: { is: withinTenant({}, tenant) } },
    select: { id: true, replacesRelationId: true },
  });
  if (!inTenant) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (mentorId) {
    const mentorInTenant = await prisma.user.findFirst({
      where: withinTenant({ id: mentorId }, tenant),
      select: { id: true },
    });
    if (!mentorInTenant) return NextResponse.json({ error: 'Mentor not found' }, { status: 404 });
  }

  // Shared with the mentor's own accept/reject step (#1188) — one behavior,
  // two authorizations (an admin may decide any request with any mentor).
  const result = await decideMentorshipRequest({
    requestId,
    action,
    mentorId,
    suggestionBatchId,
    decisionNote,
    schedule: { expectedEndDate, durationMonths, expectedMeetingIntervalWeeks },
    locale: await getLocale(),
    reason,
    actorId: session.user.id,
    actorEmail: session.user.email ?? null,
    request,
  });
  // What the replaced mentor still had on the calendar with them, if the admin asked.
  if (action === 'approve' && cancelMeetings && result.status === 200 && inTenant.replacesRelationId) {
    await callOffPairMeetings({ id: inTenant.replacesRelationId, orgId: session.user.orgId ?? null }, session.user.id);
  }
  return NextResponse.json(result.body, { status: result.status });
  });
}
