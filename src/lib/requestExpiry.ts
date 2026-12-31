// The daily mentorship-request sweep (#1775) — the ONLY writer of a request's
// expiry state (`nudgeSentAt`, and the PENDING → EXPIRED move). The rule is
// src/lib/requestExpiryRule.ts; this file applies it.
//
// Every write is a guarded `updateMany` on the state it read: a request an
// admin decided (or a mentee withdrew a moment ago) is not expired over the
// top of that decision, and two overlapping runs cannot both nudge — the one
// whose update hit 0 rows sends nothing. A rerun of the sweep therefore finds
// nothing new (at-least-once safe, the job queue's contract).
//
// Notifications are in-app (`notify`), like every other step of the request
// lifecycle; the nudge is ONE per request, ever.
import { tenantAdminIds } from '@/lib/tenantAdmins';
import { prisma } from '@/lib/prisma';
import { notifyEvent } from '@/lib/notifications/router';
import { defaultOrgId } from '@/lib/defaultOrg';
import { REQUEST_NUDGE_AFTER_DAYS, expiryAction } from '@/lib/requestExpiryRule';

const DAY = 24 * 60 * 60 * 1000;
const BATCH = 500;

export interface RequestSweepResult {
  expired: number;
  nudged: number;
}

export async function sweepMentorshipRequests(now: Date = new Date()): Promise<RequestSweepResult> {
  const result: RequestSweepResult = { expired: 0, nudged: 0 };
  // Nothing younger than the nudge age can need either action.
  const due = await prisma.mentorshipRequest.findMany({
    where: { status: 'PENDING', createdAt: { lte: new Date(now.getTime() - REQUEST_NUDGE_AFTER_DAYS * DAY) } },
    select: {
      id: true,
      status: true,
      createdAt: true,
      expiresAt: true,
      nudgeSentAt: true,
      menteeId: true,
      preferredMentorId: true,
      replacesRelationId: true,
      preferredMentor: { select: { id: true, isActive: true, role: true } },
      mentee: { select: { fullName: true, orgId: true } },
    },
    orderBy: { createdAt: 'asc' },
    take: BATCH,
  });

  let fallbackOrg: string | null | undefined;
  for (const req of due) {
    const action = expiryAction(req, now);
    if (action === 'expire') {
      const moved = await prisma.mentorshipRequest.updateMany({
        where: { id: req.id, status: 'PENDING' },
        data: { status: 'EXPIRED' },
      });
      if (moved.count === 1) {
        result.expired++;
        await notifyEvent(req.menteeId, 'mentorship_request.expired', {}, { orgId: req.mentee.orgId, dedupeKey: `mentorship-request-expired:${req.id}` });
      }
    } else if (action === 'nudge') {
      const claimed = await prisma.mentorshipRequest.updateMany({
        where: { id: req.id, status: 'PENDING', nudgeSentAt: null },
        data: { nudgeSentAt: now },
      });
      if (claimed.count !== 1) continue;
      result.nudged++;
      // The named mentor holds it — unless it is a re-match, which only an
      // admin may decide (#1801), or the mentor is gone; then the org's admins.
      const mentor = req.preferredMentor;
      let recipients: string[];
      if (mentor && mentor.isActive && mentor.role === 'MENTOR' && !req.replacesRelationId) {
        recipients = [mentor.id];
      } else {
        if (req.mentee.orgId == null && fallbackOrg === undefined) fallbackOrg = await defaultOrgId();
        const orgId = req.mentee.orgId ?? fallbackOrg ?? null;
        // A request has no programme yet: an org-level notice, no PROGRAM_ADMIN (#3485).
        recipients = await tenantAdminIds(orgId);
      }
      // On the bell and by mail: a week without an answer usually means that
      // whoever has to answer has not been signed in.
      await notifyEvent(recipients, 'mentorship_request.nudge', { from: req.mentee.fullName }, { orgId: req.mentee.orgId, dedupeKey: `mentorship-request-nudge:${req.id}` });
    }
  }
  return result;
}
