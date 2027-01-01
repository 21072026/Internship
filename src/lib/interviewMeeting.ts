// An interview is a request, a meeting and (often) a scorecard panel. This file
// keeps the three saying the same thing when the meeting moves or is called
// off, and tells the people the meeting's own notices do not know: the company
// that asked, and the interviewers on the panel. The pair and the external
// guests are the meeting's people (src/lib/meetingChangeNotices.ts).
//
// Nothing here names the candidate to an interviewer: under blind review
// (#819) a notice is read before the scores are given.

import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { emit } from '@/lib/events/emit';
import { logActivity } from '@/lib/activity';
import { intlLocaleFor } from '@/lib/intlLocale';
import { notifyEvent } from '@/lib/notifications/router';
import { formatInTimeZone } from '@/lib/timezone';

/** A confirmed time on the reader's own clock and in their language (#1422). */
export function confirmedTime(when: Date, timeZone: string | null | undefined, preferredLanguage: string | null | undefined): string {
  return formatInTimeZone(when, timeZone, undefined, intlLocaleFor(preferredLanguage));
}

const INTERVIEW_SELECT = {
  id: true, orgId: true, companyId: true, requisitionId: true, scheduledAt: true, meetingId: true,
  requisition: { select: { title: true } },
  panel: {
    select: {
      id: true, closedAt: true,
      members: { select: { userId: true } },
      scorecards: { where: { submittedAt: { not: null } }, select: { authorId: true } },
    },
  },
} satisfies Prisma.InterviewRequestSelect;
type Interview = Prisma.InterviewRequestGetPayload<{ select: typeof INTERVIEW_SELECT }>;

const READER = { id: true, timezone: true, preferredLanguage: true } as const;

/** The signed-in people of the company that asked for the interview. */
export async function tellCompany(interview: Pick<Interview, 'id' | 'orgId' | 'companyId' | 'requisitionId' | 'requisition'>, what: 'scheduled' | 'moved' | 'cancelled', when: Date | null, actorId: string) {
  const users = await prisma.user.findMany({
    where: { orgId: interview.orgId, companyId: interview.companyId, role: 'COMPANY', isActive: true, id: { not: actorId } },
    select: READER,
  });
  const title = interview.requisition.title;
  const opts = { orgId: interview.orgId, dedupeKey: `interview:${interview.id}:${what}:${when?.toISOString() ?? ''}` };
  for (const user of users) {
    const payload = { title, requisitionId: interview.requisitionId };
    if (what === 'cancelled') await notifyEvent(user.id, 'interview_request.cancelled', payload, opts);
    else if (when) await notifyEvent(user.id, `interview_request.${what}`, { ...payload, when: confirmedTime(when, user.timezone, user.preferredLanguage) }, opts);
  }
}

/** The panel's interviewers who still have a scorecard to write. */
async function tellInterviewers(interview: Interview, what: 'moved' | 'calledOff', when: Date | null, actorId: string) {
  const panel = interview.panel;
  if (!panel || panel.closedAt || !when) return;
  const scored = new Set(panel.scorecards.map((s) => s.authorId));
  const people = await prisma.user.findMany({
    where: { orgId: interview.orgId, isActive: true, id: { in: panel.members.map((m) => m.userId).filter((id) => id !== actorId && !scored.has(id)) } },
    select: READER,
  });
  for (const person of people) {
    await notifyEvent(
      person.id,
      `interview.${what}`,
      { when: confirmedTime(when, person.timezone, person.preferredLanguage), panelId: panel.id },
      { orgId: interview.orgId, dedupeKey: `panel:${panel.id}:${what}:${when.toISOString()}` },
    );
  }
}

/** After a request became CANCELLED: everyone the meeting's own notices do not reach. */
export async function tellInterviewCalledOff(requestId: string, actorId: string) {
  const interview = await prisma.interviewRequest.findUnique({ where: { id: requestId }, select: INTERVIEW_SELECT });
  if (!interview) return;
  await tellCompany(interview, 'cancelled', interview.scheduledAt, actorId);
  await tellInterviewers(interview, 'calledOff', interview.scheduledAt, actorId);
}

/**
 * These meetings were called off (or are about to be deleted) from the
 * calendar: an interview among them is called off with them. Without this the
 * request kept saying SCHEDULED and nobody told the company.
 */
export async function interviewMeetingsCalledOff(meetingIds: string[], actor: { id: string; email?: string | null }, reason: string | null, request?: Request) {
  if (meetingIds.length === 0) return;
  const interviews = await prisma.interviewRequest.findMany({ where: { meetingId: { in: meetingIds }, status: 'SCHEDULED' }, select: INTERVIEW_SELECT });
  for (const interview of interviews) {
    const changed = await prisma.interviewRequest.updateMany({
      where: { id: interview.id, orgId: interview.orgId, status: 'SCHEDULED' },
      data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledById: actor.id, cancelReason: reason?.trim() || null },
    });
    if (changed.count !== 1) continue;
    await logActivity({
      action: 'interview_request.cancelled', actorId: actor.id, actorEmail: actor.email ?? null,
      targetType: 'interview_request', targetId: interview.id, detail: `from=SCHEDULED; meeting=${interview.meetingId}`, request, orgId: interview.orgId,
    });
    await tellInterviewCalledOff(interview.id, actor.id);
    await emit('interview_request.cancelled', { requestId: interview.id, meetingId: interview.meetingId }, { orgId: interview.orgId, actor: { id: actor.id, type: 'user' } });
  }
}

/** These meetings have a new time: the request and an open panel follow it. */
export async function interviewMeetingsMoved(meetingIds: string[], actorId: string) {
  if (meetingIds.length === 0) return;
  const interviews = await prisma.interviewRequest.findMany({
    where: { meetingId: { in: meetingIds }, status: 'SCHEDULED' },
    select: { ...INTERVIEW_SELECT, meeting: { select: { scheduledAt: true } } },
  });
  for (const interview of interviews) {
    const when = interview.meeting?.scheduledAt ?? null;
    if (!when || when.getTime() === interview.scheduledAt?.getTime()) continue;
    await prisma.interviewRequest.updateMany({ where: { id: interview.id, orgId: interview.orgId }, data: { scheduledAt: when } });
    if (interview.panel && !interview.panel.closedAt) await prisma.interviewPanel.updateMany({ where: { id: interview.panel.id, orgId: interview.orgId }, data: { scheduledAt: when } });
    await tellCompany(interview, 'moved', when, actorId);
    await tellInterviewers(interview, 'moved', when, actorId);
  }
}
