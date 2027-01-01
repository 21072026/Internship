import { NextResponse } from 'next/server';
import { requireCompanySeat } from '@/lib/companySeatGate';
import { notifyEvent } from '@/lib/notifications/router';
import { getServerSession } from 'next-auth';
import { requireCapability } from '@/lib/capabilityGate';
import { Prisma } from '@prisma/client';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { emit } from '@/lib/events/emit';
import { withTenantScope } from '@/lib/orgContext';
import { capRows, readListLimit } from '@/lib/listLimit';
import { resolveOrgId } from '@/lib/orgScope';
import { requireRoleOrPermission } from '@/lib/authz';
import { createInterviewRequestSchema, interviewActiveKey } from '@/lib/interviewRequests';
import { searchWhere } from '@/lib/searchText';
import { isUniqueViolation } from '@/lib/prismaErrors';

const STATUSES = ['PENDING', 'APPROVED', 'SCHEDULED', 'DECLINED', 'CANCELLED'];

// GET — the requests this reader may see, newest first: `?requisitionId=`,
// `?status=`, and `?search=` over the candidate, the role and the company.
// `counts` says how many each status holds for that search.
export async function GET(request: Request) {
  const gate = await requireRoleOrPermission(['COMPANY', 'MENTOR'], 'company.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  if (session.user.role === 'COMPANY' && !session.user.companyId) return NextResponse.json({ error: 'Company assignment is required', code: 'company_not_assigned' }, { status: 403 });
  const orgId = resolveOrgId(session);
  if (!orgId) return NextResponse.json({ error: 'Organization is required', code: 'organization_required' }, { status: 403 });

  return withTenantScope(session, async () => {
    const params = new URL(request.url).searchParams;
    const requisitionId = params.get('requisitionId') || undefined;
    const status = STATUSES.find((s) => s === params.get('status'));
    const anyStatus: Prisma.InterviewRequestWhereInput = {
      orgId,
      ...(requisitionId ? { requisitionId } : {}),
      ...(session.user.role === 'COMPANY' ? { companyId: session.user.companyId! } : {}),
      ...(session.user.role === 'MENTOR' ? { mentee: { menteeRelations: { some: { mentorId: session.user.id, status: 'ACTIVE', orgId } } } } : {}),
      ...searchWhere<Prisma.InterviewRequestWhereInput>((params.get('search') ?? '').trim().slice(0, 200), (text) => [
        { mentee: { fullName: text } },
        { requisition: { title: text } },
        { company: { name: text } },
      ]),
    };
    const where: Prisma.InterviewRequestWhereInput = { ...anyStatus, ...(status ? { status } : {}) };
    if (session.user.role === 'COMPANY' && requisitionId) {
      const own = await prisma.requisition.findFirst({ where: { id: requisitionId, orgId, companyId: session.user.companyId! }, select: { id: true } });
      if (!own) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }
    const limit = readListLimit(request, 100);
    const found = await prisma.interviewRequest.findMany({
      where, orderBy: { createdAt: 'desc' }, take: limit + 1,
      include: {
        company: { select: { id: true, name: true } },
        requisition: { select: { id: true, title: true } },
        mentee: {
          select: {
            id: true,
            fullName: true,
            menteeRelations: {
              where: {
                orgId,
                status: 'ACTIVE',
                ...(session.user.role === 'MENTOR' ? { mentorId: session.user.id } : {}),
                ...(session.user.role === 'COMPANY' ? { companyId: session.user.companyId! } : {}),
              },
              select: { id: true },
              take: 1,
            },
          },
        },
        decidedBy: { select: { id: true, fullName: true } },
      },
    });
    const { rows: requests, hasMore } = capRows(found, limit);
    const groups = await prisma.interviewRequest.groupBy({ by: ['status'], where: anyStatus, _count: { _all: true } });
    const counts = Object.fromEntries(groups.map((g) => [g.status, g._count._all]));
    // The queue prints proposed interview slots with an explicit zone label
    // (#1422). The browser can guess a zone, but a zone the person actually
    // *saved* is the one their reminder emails already use, so hand it over and
    // let the client prefer it (`viewerTimeZone`). Null when they never set one.
    const viewer = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { timezone: true },
    });
    return NextResponse.json({ requests, counts, hasMore, viewerTimezone: viewer?.timezone ?? null });
  });
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // Placement write (#2364). Before the COMPANY-only role check on purpose:
  // the gate is about the actor's vertical, and "not your module" is the
  // more specific answer than "not your role".
  const capGate = await requireCapability(session.user.orgId, 'placements');
  if (capGate) return capGate;
  if (session.user.role !== 'COMPANY') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  if (!session.user.companyId) return NextResponse.json({ error: 'Company assignment is required', code: 'company_not_assigned' }, { status: 403 });
  // Seats (#1870): the route refuses, never a hidden button.
  const seatGate = await requireCompanySeat(session, 'interview.request');
  if (seatGate) return seatGate;
  const orgId = resolveOrgId(session);
  if (!orgId) return NextResponse.json({ error: 'Organization is required', code: 'organization_required' }, { status: 403 });
  const parsed = createInterviewRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request', code: 'validation_failed' }, { status: 400 });

  return withTenantScope(session, async () => {
    const { requisitionId, menteeId, note, proposedSlots } = parsed.data;
    // Shortlisted means either the company's flag or the application itself
    // standing at SHORTLISTED — an applicant moved there on the board (#1838)
    // has no flag, and the application is the record.
    const [requisition, relation, shortlist, shortlistedApplication] = await Promise.all([
      prisma.requisition.findFirst({ where: { id: requisitionId, orgId, companyId: session.user.companyId! }, select: { id: true } }),
      prisma.mentorshipRelation.findFirst({ where: { orgId, companyId: session.user.companyId!, menteeId, status: 'ACTIVE' }, select: { id: true, mentorId: true, mentee: { select: { fullName: true } } } }),
      prisma.companyInterest.findFirst({ where: { companyId: session.user.companyId!, menteeId, requisitionId, status: 'SHORTLISTED' }, select: { id: true } }),
      prisma.application.findFirst({ where: { orgId, requisitionId, menteeId, stage: 'SHORTLISTED' }, select: { id: true } }),
    ]);
    if (!requisition || !relation || (!shortlist && !shortlistedApplication)) return NextResponse.json({ error: 'Not found', code: 'not_found' }, { status: 404 });
    try {
      const created = await prisma.interviewRequest.create({
        data: { requisitionId, menteeId, companyId: session.user.companyId!, orgId, note: note || null, proposedSlots: proposedSlots ?? undefined, activeKey: interviewActiveKey(requisitionId, menteeId) },
      });
      await emit(
        'interview_request.created',
        { requestId: created.id, requisitionId, menteeId, companyId: created.companyId },
        { orgId, actor: { id: session.user.id, type: 'user' } },
      );
      // The mentee's active mentor decides it (interviewRequestActorWhere), so
      // they are told — in-app, by mail, and on chat with Approve/Decline on the card
      // (#1949), which call decideInterviewRequest() as them.
      await notifyEvent(relation.mentorId, 'interview_request.received', { menteeName: relation.mentee.fullName }, {
        dedupeKey: `interview-request:${created.id}`,
        chatCard: {
          subjectKey: `interview-request:${created.id}`,
          actionUrl: null,
          supersede: false,
          buttons: [
            { label: 'approve', actionId: 'interview_request.approve', value: created.id },
            { label: 'decline', actionId: 'interview_request.decline', value: created.id },
          ],
        },
      });
      return NextResponse.json({ request: created }, { status: 201 });
    } catch (error) {
      if (isUniqueViolation(error)) return NextResponse.json({ error: 'A pending request already exists', code: 'already_pending' }, { status: 409 });
      throw error;
    }
  });
}
