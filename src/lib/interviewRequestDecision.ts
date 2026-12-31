// Moved out of src/app/api/interview-requests/[id]/route.ts (#1949) so the
// chat card's Approve/Decline call the same code; see decideInterviewRequest().
import type { Session } from 'next-auth';
import { NextResponse } from 'next/server';
import { requireCapability } from '@/lib/capabilityGate';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { requireRoleOrPermission } from '@/lib/authz';
import { decideInterviewRequestSchema, interviewRequestActorWhere } from '@/lib/interviewRequests';
import { isInterviewDeclineReasonCode } from '@/lib/interviewDeclineReasons';
import { notifyEvent } from '@/lib/notifications/router';
import { logActivity } from '@/lib/activity';
import { emit } from '@/lib/events/emit';
import { advanceApplicationOnInterview } from '@/lib/applicationStage';
import { stageTransaction } from '@/lib/applicationStageEvents';

/**
 * A mentor (or an admin) approves or declines an interview request — the ONE
 * path that decides one (#1949): PATCH /api/interview-requests/[id] and the
 * chat card's Approve/Decline both call it with the caller's session, so the
 * capability gate, the role/permission gate, the actor rule
 * (interviewRequestActorWhere), the guarded PENDING → decided write and the
 * notifications are the same whichever door the decision came in by.
 */
export async function decideInterviewRequest(session: Session, id: string, input: unknown, request?: Request | null): Promise<NextResponse> {
  // Placement write (#2364).
  const capGate = await requireCapability(session.user.orgId, 'placements');
  if (capGate) return capGate;
  const gate = await requireRoleOrPermission(['MENTOR'], 'company.write', { request, session });
  if ('error' in gate) return gate.error;
  const orgId = resolveOrgId(session);
  if (!orgId) return NextResponse.json({ error: 'Organization is required', code: 'organization_required' }, { status: 403 });
  const parsed = decideInterviewRequestSchema.safeParse(input);
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request', code: 'validation_failed' }, { status: 400 });

  return withTenantScope(session, async () => {
    // The actor rule lives in the lib (#1844) and is shared with /schedule and /cancel.
    const scope = interviewRequestActorWhere({ role: session.user.role, userId: session.user.id, orgId });
    if (!scope) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const current = await prisma.interviewRequest.findFirst({
      where: { id, ...scope },
      select: { id: true, status: true, menteeId: true, requisitionId: true, companyId: true, mentee: { select: { preferredLanguage: true } } },
    });
    if (!current) return NextResponse.json({ error: 'Not found', code: 'not_found' }, { status: 404 });
    if (current.status !== 'PENDING') return NextResponse.json({ error: 'Request already decided', code: 'already_decided' }, { status: 409 });
    if (
      parsed.data.action === 'decline' &&
      (!parsed.data.declineReasonCode || !isInterviewDeclineReasonCode(parsed.data.declineReasonCode))
    ) {
      return NextResponse.json({ error: 'A valid declineReasonCode is required', code: 'decline_reason_required' }, { status: 400 });
    }
    const nextStatus = parsed.data.action === 'approve' ? 'APPROVED' : 'DECLINED';
    const decidedAt = new Date();
    const declineReasonCode = parsed.data.action === 'decline' ? parsed.data.declineReasonCode! : null;
    const declineNote = parsed.data.action === 'decline' ? parsed.data.declineNote?.trim() || null : null;
    const result = await stageTransaction(async (tx) => {
      const changed = await tx.interviewRequest.updateMany({
        where: { id: current.id, orgId, status: 'PENDING' },
        data: {
          status: nextStatus,
          decidedById: session.user.id,
          decidedAt,
          ...(nextStatus === 'DECLINED' ? { declineReasonCode, declineNote } : {}),
          activeKey: null,
        },
      });
      if (changed.count !== 1) return null;
      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          action: 'INTERVIEW_REQUEST_DECIDED',
          targetId: current.id,
          orgId: resolveOrgId(session),
          detail: `${nextStatus}; mentee=${current.menteeId}; requisition=${current.requisitionId}${declineReasonCode ? `; reason=${declineReasonCode}` : ''}`,
        },
      });
      // Write-through (#1836): an approved interview moves the shortlisted
      // application to INTERVIEW in the same transaction; a missing or
      // differently-staged application never blocks the approval.
      const advanced =
        nextStatus === 'APPROVED'
          ? await advanceApplicationOnInterview(tx, { requisitionId: current.requisitionId, menteeId: current.menteeId, actorId: session.user.id })
          : null;
      return { advanced };
    });
    if (!result) return NextResponse.json({ error: 'Request already decided', code: 'already_decided' }, { status: 409 });
    // After the commit (#1998); the decline note never leaves the programme.
    const decided = { requestId: current.id, requisitionId: current.requisitionId, menteeId: current.menteeId };
    const actor = { id: session.user.id, type: 'user' as const };
    if (nextStatus === 'APPROVED') await emit('interview_request.approved', decided, { orgId, actor });
    else await emit('interview_request.declined', { ...decided, reasonCode: declineReasonCode! }, { orgId, actor });
    if (result.advanced) {
      await logActivity({
        action: 'application.stage.set',
        actorId: session.user.id,
        actorEmail: session.user.email ?? null,
        targetType: 'application',
        targetId: result.advanced.applicationId,
        detail: `${result.advanced.fromStage} -> INTERVIEW; via=interview_request.approved`,
        request: request ?? undefined,
        orgId,
      });
    }
    // Through the router (#1944): who may hear each answer is the catalogue
    // entry's `audience` (approved: the mentee and the company; declined: the
    // company only — the decline reason code never reaches the candidate), and
    // chat rides along for anybody with a confirmed identity. InterviewRequest
    // does not record which company user created it, so the decision belongs
    // to the company account as a whole: every active user of it hears.
    const companyUsers = await prisma.user.findMany({
      where: { orgId, companyId: current.companyId, role: 'COMPANY', isActive: true },
      select: { id: true },
    });
    const dedupeKey = `interview-request-decided:${current.id}`;
    if (nextStatus === 'APPROVED') {
      // The company asked and is seldom signed in: it is mailed as well. The
      // candidate's own mail is the appointment, once there is one.
      await notifyEvent(companyUsers.map((u) => u.id), 'interview_request.approved', { requisitionId: current.requisitionId }, { dedupeKey, orgId });
      await notifyEvent(current.menteeId, 'interview_request.approved', { requisitionId: current.requisitionId }, { channels: ['inApp', 'chat'], dedupeKey, orgId });
    } else if (companyUsers.length > 0) {
      await notifyEvent(
        companyUsers.map((u) => u.id),
        'interview_request.declined',
        { reasonCode: declineReasonCode!, requisitionId: current.requisitionId },
        { dedupeKey, orgId }
      );
    }
    return NextResponse.json({ ok: true, status: nextStatus, pipelineRecommendation: nextStatus === 'APPROVED' ? 'INTERVIEW_PENDING_250' : null });
  });
}
