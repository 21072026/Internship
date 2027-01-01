import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity';
import { emit } from '@/lib/events/emit';
import { notifyEvent } from '@/lib/notifications/router';
import { tellInterviewCalledOff } from '@/lib/interviewMeeting';
import { noticeMeetingsCancelled } from '@/lib/meetingChangeNotices';
import { cancelMeetingRows } from '@/lib/meetingCancel';
import { CANCELLABLE_INTERVIEW_STATUSES } from '@/lib/interviewRequests';

// Calling an interview off: the request, its meeting and everybody who was
// expecting it. One way for the cancel button and for an application that left
// the running while its interview was still ahead.

export const CANCELLABLE_INTERVIEW_SELECT = {
  id: true, orgId: true, status: true, menteeId: true, meetingId: true,
  requisition: { select: { title: true } },
  mentee: { select: { menteeRelations: { where: { status: 'ACTIVE' as const }, select: { mentorId: true }, take: 1 } } },
} as const;

type CancellableInterview = {
  id: string; orgId: string; status: string; menteeId: string; meetingId: string | null;
  requisition: { title: string };
  mentee: { menteeRelations: { mentorId: string }[] };
};

/** False when the request changed meanwhile: somebody else decided, scheduled or cancelled it. */
export async function callOffInterviewRequest(
  current: CancellableInterview,
  actor: { id: string; email?: string | null },
  { by, reason = null, request }: { by: string; reason?: string | null; request?: Request },
): Promise<boolean> {
  const { orgId } = current;
  const now = new Date();
  const changed = await prisma.interviewRequest.updateMany({
    where: { id: current.id, orgId, status: current.status },
    data: { status: 'CANCELLED', activeKey: null, cancelledAt: now, cancelledById: actor.id, cancelReason: reason },
  });
  if (changed.count !== 1) return false;
  // The meeting, if one was created: off both calendars through the one
  // cancel path, the row kept for its notes (#1980).
  if (current.meetingId) await cancelMeetingRows({ ids: [current.meetingId], actorId: actor.id, reason, now, orgId });
  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      action: 'INTERVIEW_REQUEST_CANCELLED',
      targetId: current.id,
      orgId,
      detail: `from=${current.status}; by=${by}; meeting=${current.meetingId ?? 'none'}${reason ? `; reason=${reason}` : ''}`,
    },
  });

  // Tell everyone who was expecting it, except the one who called it off. Nobody
  // on the candidate's side expected a request that was never approved.
  // With a meeting on the calendar the mail is its cancellation, which takes
  // it off the calendar too; without one there was only the approval. The
  // reason stays with the programme and the company, whoever wrote it.
  if (current.status !== 'PENDING') {
    const opts = { orgId, dedupeKey: `interview:${current.id}:cancelled`, ...(current.meetingId ? { channels: ['inApp', 'push'] as const } : {}) };
    for (const userId of [current.menteeId, current.mentee.menteeRelations[0]?.mentorId]) {
      if (userId && userId !== actor.id) await notifyEvent(userId, 'interview_request.cancelled', { title: current.requisition.title }, opts);
    }
  }
  if (current.meetingId) await noticeMeetingsCancelled([current.meetingId], actor.id, null, { mailOnly: true });
  await tellInterviewCalledOff(current.id, actor.id);
  await logActivity({
    action: 'interview_request.cancelled',
    actorId: actor.id,
    actorEmail: actor.email ?? null,
    targetType: 'interview_request',
    targetId: current.id,
    detail: `from=${current.status}; meeting=${current.meetingId ?? 'none'}${reason ? `; reason=${reason}` : ''}`,
    request,
    orgId,
  });
  // The reason stays off the bus (#1998): free text, and the company's own
  // words when it cancelled.
  await emit('interview_request.cancelled', { requestId: current.id, meetingId: current.meetingId }, { orgId, actor: { id: actor.id, type: 'user' } });
  return true;
}

/**
 * An application was rejected or withdrawn: what was still ahead of it is called
 * off. An interview that already took place stays as it was.
 */
export async function callOffInterviewsOfClosedApplication(applicationId: string, actorId: string): Promise<void> {
  const application = await prisma.application.findFirst({
    where: { id: applicationId, stage: { in: ['REJECTED', 'WITHDRAWN'] } },
    select: { orgId: true, requisitionId: true, menteeId: true, stage: true },
  });
  if (!application) return;
  const { orgId, requisitionId, menteeId } = application;
  const ahead = await prisma.interviewRequest.findMany({
    where: {
      orgId, requisitionId, menteeId,
      OR: [
        { status: { in: ['PENDING', 'APPROVED'] } },
        { status: 'SCHEDULED', scheduledAt: { gt: new Date() } },
      ],
    },
    select: CANCELLABLE_INTERVIEW_SELECT,
  });
  for (const interview of ahead) await callOffInterviewRequest(interview, { id: actorId }, { by: `application ${application.stage}` });
}

export const isCancellableInterview = (status: string): boolean => (CANCELLABLE_INTERVIEW_STATUSES as readonly string[]).includes(status);
