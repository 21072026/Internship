import { NextResponse } from 'next/server';
import { z } from 'zod';
import { relationScheduleFields } from '@/lib/relationSchedule';
import { requireRoleOrPermission } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { decideMentorshipRequest } from '@/lib/mentorshipDecision';
import { capRows, readListLimit } from '@/lib/listLimit';
import { withTenantScope } from '@/lib/orgContext';
import { requireCapability } from '@/lib/capabilityGate';

// The mentor's own application inbox (#1188): public /apply/[mentorId]
// submissions now land here as PENDING MentorshipRequests naming this mentor,
// and the mentor accepts (creating the relation) or politely declines — both
// notify + e-mail the applicant via the shared decision service. Server-side
// authorization throughout: only requests whose preferredMentorId is the
// caller are visible or decidable.

// GET — my pending applications, oldest first.
export async function GET(request: Request) {
  const gate = await requireRoleOrPermission(['MENTOR'], 'program.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  // A mentor's inbox of mentee applications (P3, MKT-6).
  const capGate = await requireCapability(session.user.orgId, 'mentorship');
  if (capGate) return capGate;
  return await withTenantScope(session, async () => {
    const limit = readListLimit(request, 50);
    const found = await prisma.mentorshipRequest.findMany({
      // `replacesRelationId: null` keeps re-match requests (#1801) out of a
      // mentor's inbox entirely: they are worked by an admin, because approving
      // one also closes someone else's live pairing. It is a privacy line too —
      // no mentor-facing query may ever reach `rematchReason`/`rematchNote`.
      where: { status: 'PENDING', preferredMentorId: session.user.id, replacesRelationId: null },
      orderBy: { createdAt: 'asc' },
      take: limit + 1,
      select: {
        id: true,
        message: true,
        targetPosition: true,
        preferredField: true,
        preferredLanguages: true,
        createdAt: true,
        mentee: { select: { id: true, fullName: true, university: true, department: true, city: true, skills: true } },
      },
    });
    const { rows: requests, hasMore } = capRows(found, limit);
    return NextResponse.json({ requests, hasMore });
  });
}

const decideSchema = z.object({
  requestId: z.string().min(1),
  action: z.enum(['accept', 'reject']),
  // The agreed duration and rhythm (#1784), all optional.
  ...relationScheduleFields,
});

// PUT — accept (relation with ME) or reject. No mentorId parameter exists on
// purpose: a mentor can only ever assign themself.
export async function PUT(request: Request) {
  const gate = await requireRoleOrPermission(['MENTOR'], 'program.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  // A mentor's inbox of mentee applications (P3, MKT-6).
  const capGate = await requireCapability(session.user.orgId, 'mentorship');
  if (capGate) return capGate;
  return await withTenantScope(session, async () => {
    const parsed = decideSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });

    const result = await decideMentorshipRequest({
      requestId: parsed.data.requestId,
      action: parsed.data.action === 'accept' ? 'approve' : 'reject',
      mentorId: session.user.id,
      actorId: session.user.id,
      actorEmail: session.user.email ?? null,
      restrictToPreferredMentorId: session.user.id,
      schedule: {
        expectedEndDate: parsed.data.expectedEndDate,
        durationMonths: parsed.data.durationMonths,
        expectedMeetingIntervalWeeks: parsed.data.expectedMeetingIntervalWeeks,
      },
      request,
    });
    return NextResponse.json(result.body, { status: result.status });
  });
}
