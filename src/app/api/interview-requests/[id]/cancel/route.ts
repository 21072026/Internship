import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { withRequestScope } from '@/lib/requestContext';
import { requireCapability } from '@/lib/capabilityGate';
import { resolveOrgId } from '@/lib/orgScope';
import { requireRoleOrPermission } from '@/lib/authz';
import { CANCELLABLE_INTERVIEW_SELECT, callOffInterviewRequest, isCancellableInterview } from '@/lib/interviewCancel';
import { cancelInterviewRequestSchema, interviewRequestActorWhere } from '@/lib/interviewRequests';

// POST — call an approved or scheduled interview off (#1844): the request
// becomes CANCELLED with the reason, and the linked Meeting leaves both
// calendars through the shared cancel path (src/lib/meetingCancel.ts) — never
// by deleting the row. Actors: the programme (ADMIN, the mentee's active
// MENTOR) and the requesting COMPANY for its own request. Everyone else who was
// expecting the interview is told.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withRequestScope(request, async () => {
    const session = await getServerSession(authOptions);
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    // Placement write (#2364).
    const capGate = await requireCapability(session.user.orgId, 'placements');
    if (capGate) return capGate;
    const role = session.user.role;
    const gate = await requireRoleOrPermission(['MENTOR', 'COMPANY'], 'company.write', { request });
    if ('error' in gate) return gate.error;
    if (role === 'COMPANY' && !session.user.companyId) {
      return NextResponse.json({ error: 'Company assignment is required', code: 'company_not_assigned' }, { status: 403 });
    }
    const orgId = resolveOrgId(session);
    if (!orgId) return NextResponse.json({ error: 'Organization is required', code: 'organization_required' }, { status: 403 });
    const parsed = cancelInterviewRequestSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request', code: 'validation_failed' }, { status: 400 });
    const reason = parsed.data.reason?.trim() || null;
    const { id } = await params;
    const scope = interviewRequestActorWhere({ role, userId: session.user.id, orgId, companyId: session.user.companyId ?? null });
    if (!scope) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    return withTenantScope(session, async () => {
      const current = await prisma.interviewRequest.findFirst({
        where: { id, ...scope },
        select: CANCELLABLE_INTERVIEW_SELECT,
      });
      if (!current) return NextResponse.json({ error: 'Not found', code: 'not_found' }, { status: 404 });
      if (!isCancellableInterview(current.status)) {
        return NextResponse.json({ error: 'Only an approved or scheduled request can be cancelled', code: 'not_cancellable', status: current.status }, { status: 409 });
      }
      // The request, its meeting and everyone who was expecting it.
      if (!(await callOffInterviewRequest(current, session.user, { by: role, reason, request }))) {
        return NextResponse.json({ error: 'The request changed meanwhile', code: 'not_cancellable' }, { status: 409 });
      }
      return NextResponse.json({ ok: true, status: 'CANCELLED', meetingId: current.meetingId });
    });
  });
}
