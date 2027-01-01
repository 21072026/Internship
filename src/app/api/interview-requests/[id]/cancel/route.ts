import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { withRequestScope } from '@/lib/requestContext';
import { requireCapability } from '@/lib/capabilityGate';
import { resolveOrgId } from '@/lib/orgScope';
import { requireRoleOrPermission } from '@/lib/authz';
import { logActivity } from '@/lib/activity';
import { emit } from '@/lib/events/emit';
import { notifyEvent } from '@/lib/notifications/router';
import { tellInterviewCalledOff } from '@/lib/interviewMeeting';
import { noticeMeetingsCancelled } from '@/lib/meetingChangeNotices';
import { cancelMeetingRows } from '@/lib/meetingCancel';
import { CANCELLABLE_INTERVIEW_STATUSES, cancelInterviewRequestSchema, interviewRequestActorWhere } from '@/lib/interviewRequests';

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
        select: {
          id: true, status: true, menteeId: true, requisitionId: true, companyId: true, meetingId: true,
          requisition: { select: { title: true } },
          mentee: { select: { menteeRelations: { where: { status: 'ACTIVE' }, select: { mentorId: true }, take: 1 } } },
        },
      });
      if (!current) return NextResponse.json({ error: 'Not found', code: 'not_found' }, { status: 404 });
      if (!(CANCELLABLE_INTERVIEW_STATUSES as readonly string[]).includes(current.status)) {
        return NextResponse.json({ error: 'Only an approved or scheduled request can be cancelled', code: 'not_cancellable', status: current.status }, { status: 409 });
      }
      const now = new Date();
      const changed = await prisma.interviewRequest.updateMany({
        where: { id: current.id, orgId, status: { in: [...CANCELLABLE_INTERVIEW_STATUSES] } },
        data: { status: 'CANCELLED', cancelledAt: now, cancelledById: session.user.id, cancelReason: reason },
      });
      if (changed.count !== 1) {
        return NextResponse.json({ error: 'The request changed meanwhile', code: 'not_cancellable' }, { status: 409 });
      }
      // The meeting, if one was created: off both calendars through the one
      // cancel path, the row kept for its notes (#1980).
      if (current.meetingId) {
        await cancelMeetingRows({ ids: [current.meetingId], actorId: session.user.id, reason, now, orgId });
      }
      await prisma.auditLog.create({
        data: {
          actorId: session.user.id,
          action: 'INTERVIEW_REQUEST_CANCELLED',
          targetId: current.id,
          orgId,
          detail: `from=${current.status}; by=${role}; meeting=${current.meetingId ?? 'none'}${reason ? `; reason=${reason}` : ''}`,
        },
      });

      // Tell everyone who was expecting it — except the one who called it off.
      const title = current.requisition.title;
      const mentorId = current.mentee.menteeRelations[0]?.mentorId ?? null;
      // With a meeting on the calendar the mail is its cancellation, which takes
      // it off the calendar too; without one there was only the approval. The
      // reason stays with the programme and the company, whoever wrote it.
      const opts = { orgId, dedupeKey: `interview:${current.id}:cancelled`, ...(current.meetingId ? { channels: ['inApp', 'push'] as const } : {}) };
      for (const userId of [current.menteeId, mentorId]) {
        if (userId && userId !== session.user.id) await notifyEvent(userId, 'interview_request.cancelled', { title }, opts);
      }
      if (current.meetingId) await noticeMeetingsCancelled([current.meetingId], session.user.id, null, { mailOnly: true });
      await tellInterviewCalledOff(current.id, session.user.id);
      await logActivity({
        action: 'interview_request.cancelled',
        actorId: session.user.id,
        actorEmail: session.user.email ?? null,
        targetType: 'interview_request',
        targetId: current.id,
        detail: `from=${current.status}; meeting=${current.meetingId ?? 'none'}${reason ? `; reason=${reason}` : ''}`,
        request,
        orgId,
      });
      // The reason stays off the bus (#1998): free text, and the company's own
      // words when it cancelled.
      await emit('interview_request.cancelled', { requestId: current.id, meetingId: current.meetingId }, { orgId, actor: { id: session.user.id, type: 'user' } });
      return NextResponse.json({ ok: true, status: 'CANCELLED', meetingId: current.meetingId });
    });
  });
}
