import { ownedRecordLink } from '@/lib/ownedRecordLink';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity';
import { notify } from '@/lib/notify';
import { emailAllowed } from '@/lib/notificationPrefs';
import { emailGroupAllowedForCategory } from '@/lib/emailGroups';
import {
  sendMentorshipDecisionEmail,
  sendMenteeAssignedEmail,
  sendRematchMentorNoticeEmail,
} from '@/services/emailService';
import { checkActiveRelationLimitForMentee, planLimitError } from '@/lib/planGate';
import { mentorLoadWarnings } from '@/lib/mentorLoadWarnings';
import { resolveStartStage } from '@/lib/pipelineStages';
import { stageTrialWindow } from '@/lib/trialWindow';
import {
  findActiveMentorship,
  lockMentees,
  ALREADY_MENTORED_ERROR,
  AlreadyMentoredError,
} from '@/lib/activeMentorship';
import { Prisma } from '@prisma/client';
import { ENDED_REMATCHED, effectiveLifecycleState } from '@/lib/relationLifecycle';
import { endRelation, RELATION_CHANGED_BODY, RelationChangedError } from '@/lib/relationEnd';
import { continueGroupWithout } from '@/lib/groupContinuation';
import { raiseLifecycleChanged } from '@/lib/lifecycleEvents';
import { raiseRelationCreated } from '@/lib/relationCreatedEvent';
import { recordMatchDecision } from '@/lib/matching/decision';
import { scheduleCreateData, type RelationScheduleInput } from '@/lib/relationSchedule';
import { isBenched, MENTOR_BENCHED_ERROR } from '@/lib/participantState';
import { writePairSeats } from '@/lib/relationParticipants';
import { relationScheduleDefaults } from '@/lib/relationScheduleDefaults';
import { logger } from '@/lib/logger';

// Deciding a MentorshipRequest — extracted from the admin queue route (#590)
// so the mentor's own accept/reject step (#1188) shares one behavior: same
// plan gate, same relation creation, same notifications and decision e-mails.
// The two callers differ only in authorization: an admin decides any request
// with any mentor; a mentor decides only requests that name THEM as the
// preferred mentor, and can only assign themself.
//
// Re-match requests (#1801) travel through here too — one decision service, not
// a parallel copy. What they add: the mentee already has a live pairing (the one
// being replaced), so approving must create the new relation AND close the old
// one as ENDED_REMATCHED in the SAME transaction. Half of that applied is the
// exact data corruption this workflow exists to remove: the mentee would end up
// with two live mentors or with none.

export interface DecisionResult {
  status: number;
  body: Record<string, unknown>;
}

export async function decideMentorshipRequest(opts: {
  requestId: string;
  action: 'approve' | 'reject' | 'cancel';
  // Cancel only (#1775): why the programme withdrew the request. Required, and
  // shown to the mentee — it is the one thing they are owed.
  reason?: string;
  // The mentor the approved relation is created with (approve only).
  mentorId?: string;
  actorId: string;
  actorEmail?: string | null;
  // Mentor-facing route: the request must carry this preferredMentorId, or the
  // caller may not touch it (server-side authorization, not a UI filter).
  restrictToPreferredMentorId?: string;
  request?: Request;
  // The audit record (#1789): the suggestion batch the decider was shown and
  // their note. Both optional; the record is written either way.
  suggestionBatchId?: string;
  decisionNote?: string;
  // What the pair agrees to (#1784); the org's defaults fill what is left out.
  schedule?: RelationScheduleInput;
  locale?: string;
}): Promise<DecisionResult> {
  const { requestId, action, mentorId, actorId, actorEmail, restrictToPreferredMentorId, request, reason } = opts;

  const req = await prisma.mentorshipRequest.findUnique({
    where: { id: requestId },
    select: {
      id: true,
      status: true,
      menteeId: true,
      preferredMentorId: true,
      // Re-match (#1801): the live pairing this request asks to replace. The
      // mentee's `rematchReason`/`rematchNote` are deliberately NOT selected —
      // nothing on this path needs them, and the outgoing mentor's notice below
      // is built from names and dates only.
      replacesRelationId: true,
      // The programme the new relation joins (#1626) — server-written only.
      programId: true,
      replacesRelation: {
        select: {
          id: true,
          status: true,
          lifecycleState: true,
          stageDeadline: true,
          stageDeadlineRemainingDays: true,
          orgId: true,
          kind: true,
          mentor: {
            select: {
              id: true,
              fullName: true,
              email: true,
              orgId: true,
              preferredLanguage: true,
              emailNotifications: true,
              notificationPrefs: true,
            },
          },
        },
      },
      mentee: {
        select: { fullName: true, email: true, orgId: true, emailNotifications: true, notificationPrefs: true },
      },
    },
  });
  if (!req) return { status: 404, body: { error: 'Not found' } };
  if (restrictToPreferredMentorId && req.preferredMentorId !== restrictToPreferredMentorId) {
    // Same shape as not-found on purpose: a mentor probing other requests'
    // ids learns nothing about their existence.
    return { status: 404, body: { error: 'Not found' } };
  }
  // A mentor-facing caller may not decide a re-match (#1801) even when it names
  // them as the preferred replacement: approving one closes ANOTHER mentor's
  // live pairing, which is an admin's call. Same not-found shape, and the same
  // rule the mentor's inbox query already applies.
  if (restrictToPreferredMentorId && req.replacesRelationId) {
    return { status: 404, body: { error: 'Not found' } };
  }
  if (req.status !== 'PENDING') {
    return { status: 409, body: { error: 'Request already decided', code: 'already_decided' } };
  }

  if (action === 'cancel') {
    // An administrator's act only: a mentor declines (reject), never cancels.
    if (restrictToPreferredMentorId) return { status: 404, body: { error: 'Not found' } };
    const why = (reason ?? '').trim();
    if (!why) return { status: 400, body: { error: 'A reason is required to cancel', code: 'reason_required' } };
    // Guarded on PENDING: the expiry sweep or another admin may have got there
    // first; the loser changes nothing and says so.
    const cancelled = await prisma.mentorshipRequest.updateMany({
      where: { id: req.id, status: 'PENDING' },
      data: { status: 'CANCELLED', cancelledById: actorId, cancelReason: why.slice(0, 500), decidedAt: new Date() },
    });
    if (cancelled.count !== 1) {
      return { status: 409, body: { error: 'Request already decided', code: 'already_decided' } };
    }
    await logActivity({
      action: 'mentorship_request.cancelled',
      actorId,
      actorEmail: actorEmail ?? null,
      targetType: 'mentorship_request',
      targetId: req.id,
      detail: req.replacesRelationId ? `cancelled · re-match · relation ${req.replacesRelationId}` : 'cancelled',
      request,
    });
    await notify(req.menteeId, 'mentorship_request.cancelled', { reason: why.slice(0, 500) }, '/portal');
    return { status: 200, body: { ok: true } };
  }

  if (action === 'approve') {
    if (!mentorId) return { status: 400, body: { error: 'mentorId is required to approve' } };
    const mentor = await prisma.user.findUnique({
      where: { id: mentorId },
      select: {
        id: true,
        role: true,
        isActive: true,
        fullName: true,
        email: true,
        orgId: true,
        emailNotifications: true,
        notificationPrefs: true,
        mentorCapacity: true,
        acceptingMentees: true,
        participantState: true,
      },
    });
    if (!mentor || !mentor.isActive || (mentor.role !== 'MENTOR' && mentor.role !== 'ADMIN')) {
      // Carries a code so the queue UI can name the reason; without one it
      // rendered as the generic error line (#2283 follow-up).
      return { status: 400, body: { error: 'Invalid mentor', code: 'invalid_mentor' } };
    }
    // A benched mentor (#1778) is not assignable — through the admin queue or
    // their own accept alike. Refused here, not hidden in a picker.
    if (isBenched(mentor)) return { status: 409, body: { ...MENTOR_BENCHED_ERROR } };
    // The pairing a re-match replaces, but only while it is still live: if it
    // ended some other way in the meantime this is an ordinary approval and
    // there is nothing left to close.
    const replaced =
      req.replacesRelation && req.replacesRelation.status === 'ACTIVE' ? req.replacesRelation : null;
    // Re-matching into the same mentor is not a re-match.
    if (replaced && replaced.mentor.id === mentorId) {
      return { status: 400, body: { error: 'Pick a different mentor', code: 'same_mentor' } };
    }
    // One mentee, at most one ACTIVE mentor (#419). Cheap pre-flight; the real
    // guard runs inside the transaction below, and both refusals share one body
    // with POST /api/mentorship. A re-match's OWN replaced pairing is expected
    // to be live here — that is the point, the mentee keeps their mentor until
    // the decision — so only some OTHER live pairing is a refusal (#1801).
    const preflightActive = await findActiveMentorship(prisma, req.menteeId);
    if (preflightActive && preflightActive.id !== replaced?.id) {
      return { status: 409, body: { ...ALREADY_MENTORED_ERROR } };
    }

    // Plan gate (#547): approving a request creates a new active relation.
    // Skipped for a re-match — it swaps one live relation for another, so the
    // tenant's active count is unchanged, and re-matching is free core either
    // way. `gate.orgId` is still what the new relation is stamped with.
    const gate = await checkActiveRelationLimitForMentee(req.menteeId);
    if (!replaced && !gate.allowed) {
      return { status: 403, body: planLimitError(gate) };
    }

    // Capacity/availability warning (#942): advisory only, mirrors POST
    // /api/mentorship (direct assignment) — same getMentorAvailability()
    // helper, same "count ACTIVE relations *before* this new one" semantics.
    // Never blocks the approval; only the plan gate above can do that.
    const warnings = await mentorLoadWarnings(mentorId, mentor);

    // Same start stage as a direct admin assignment (#1634): the tenant's own
    // first on-path stage. Resolved before the transaction — it is a read, and
    // a read kept outside is one less statement holding the transaction open.
    const pipelineStatus = await resolveStartStage(gate.orgId);
    // A tenant whose first stage is TRIAL_ACTIVE gets the trial window with
    // the create (#2551); for every other start stage this is `{}`, no query.
    const trialWindow = await stageTrialWindow({ orgId: gate.orgId, toStage: pipelineStatus, enteredAt: new Date() });
    // The agreed duration and rhythm (#1784), counted from today — the start
    // the new relation gets by default.
    // The programme (#1626): the request's own, kept only while it is still a
    // programme of the org the relation is stamped with — a deleted one is
    // already NULL (SetNull), and a cross-org id never becomes a relation's.
    const programId = req.programId
      ? (await prisma.cohort.findFirst({ where: { id: req.programId, orgId: gate.orgId }, select: { id: true } }))?.id ?? null
      : null;
    const schedule = scheduleCreateData(opts.schedule ?? {}, new Date(), await relationScheduleDefaults(gate.orgId, programId));

    // Interactive form (was an array `$transaction`) so the ACTIVE-mentor guard
    // sits INSIDE the transaction that writes (#419) — the pre-flight above ran
    // before the plan gate, the availability count and resolveStartStage. The
    // old pairing's close belongs to the same transaction (#1801): closed as
    // ENDED_REMATCHED rather than COMPLETED so nothing downstream reads a
    // re-match as a finished programme — no certificate, not a placement (see
    // src/lib/relationLifecycle.ts). A failure anywhere in here rolls the whole
    // thing back: the mentee is never left with two live mentors or with none.
    let relation;
    try {
      relation = await prisma.$transaction(async (tx) => {
        await lockMentees(tx, [req.menteeId]);
        const active = await findActiveMentorship(tx, req.menteeId);
        // Same exception as the pre-flight: the pairing this re-match replaces
        // may still be live, any other one may not.
        if (active && active.id !== replaced?.id) {
          throw new AlreadyMentoredError(req.menteeId, active.id);
        }
        const created = await tx.mentorshipRelation.create({
          data: { mentorId, menteeId: req.menteeId, orgId: gate.orgId, cohortId: programId, pipelineStatus, ...(replaced ? { kind: replaced.kind } : {}), ...trialWindow, ...schedule },
        });
        await writePairSeats(tx, created);
        // `status: 'PENDING'` in the where is the real serializer for THIS
        // request: the UPDATE takes the row lock MySQL grants anyway, so two
        // concurrent approvals of the same request cannot both match. The loser
        // hits zero rows (P2025) and the whole transaction rolls back.
        await tx.mentorshipRequest.update({
          where: { id: req.id, status: 'PENDING' },
          data: { status: 'APPROVED', decidedById: actorId, decidedAt: new Date() },
        });
        if (replaced) {
          if (!(await endRelation(tx, replaced, { to: ENDED_REMATCHED, actorId }))) throw new RelationChangedError();
          await continueGroupWithout(tx, replaced.id);
        }
        return created;
      });
    } catch (e) {
      if (e instanceof AlreadyMentoredError) {
        return { status: 409, body: { ...ALREADY_MENTORED_ERROR } };
      }
      // Paused or ended since it was read: nothing was written, the admin looks again.
      if (e instanceof RelationChangedError) return { status: 409, body: { ...RELATION_CHANGED_BODY } };
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025') {
        return { status: 409, body: { error: 'Request already decided', code: 'already_decided' } };
      }
      throw e;
    }
    // The per-pairing audit record (#1789), after the commit — it never throws.
    // The mentor's own accept is MENTOR_ACCEPT; an admin approving the mentor
    // the mentee asked for is MENTEE_PREFERENCE; any other approval is
    // REQUEST_APPROVAL.
    await recordMatchDecision({
      orgId: relation.orgId,
      relationId: relation.id,
      menteeId: req.menteeId,
      mentorId,
      requestId: req.id,
      source: restrictToPreferredMentorId
        ? 'MENTOR_ACCEPT'
        : req.preferredMentorId === mentorId
          ? 'MENTEE_PREFERENCE'
          : 'REQUEST_APPROVAL',
      decidedById: actorId,
      suggestionBatchId: opts.suggestionBatchId ?? null,
      note: opts.decisionNote ?? null,
      locale: opts.locale,
    });
    await raiseRelationCreated({ relationId: relation.id, orgId: relation.orgId, mentorId, menteeId: req.menteeId, actorId });
    // The replaced pairing ended as a re-match (#1998), after the commit.
    if (replaced) {
      await raiseLifecycleChanged({ relationId: replaced.id, orgId: replaced.orgId, from: effectiveLifecycleState(replaced), to: ENDED_REMATCHED, reasonCode: null, actorId });
    }
    await notify(
      req.menteeId,
      replaced ? 'mentorship_request.rematchApproved' : 'mentorship_request.approved',
      {},
      '/portal'
    );
    // The mentor deciding their own queue doesn't need to be told about
    // themself — no echo (#886 rule).
    const recordLink = await ownedRecordLink(relation);
    if (mentorId !== actorId) {
      await notify(mentorId, 'mentorship_request.menteeAssigned', { menteeName: req.mentee.fullName }, recordLink);
    }

    // Email both sides (#668) — the decision used to be in-app only, so a mentee
    // who wasn't logged in never learned they had a mentor. Opt-out respected;
    // failures are logged and never fail the approval.
    if (
      req.mentee.email &&
      emailAllowed(req.mentee, 'mentorship') &&
      emailGroupAllowedForCategory(req.mentee, 'mentorship-decision')
    ) {
      try {
        await sendMentorshipDecisionEmail({
          fullName: req.mentee.fullName,
          approved: true,
          mentorName: mentor.fullName,
          orgId: req.mentee.orgId,
          // The mentee is the recipient of the decision mail — not `actorId`,
          // which is the admin (or the mentor) who pressed the button.
          userId: req.menteeId,
        });
      } catch (e) {
        logger.error('Mentorship approval email failed', { error: e });
      }
    }
    if (
      mentor.email &&
      mentorId !== actorId &&
      emailAllowed(mentor, 'mentorship') &&
      emailGroupAllowedForCategory(mentor, 'mentee-assigned')
    ) {
      try {
        await sendMenteeAssignedEmail({
          mentorName: mentor.fullName,
          menteeName: req.mentee.fullName,
          orgId: mentor.orgId,
          // This half of the pair goes to the MENTOR, so the token and the
          // preference lookup are the mentor's, not the mentee's.
          userId: mentor.id,
          path: recordLink,
        });
      } catch (e) {
        logger.error('Mentee assignment email failed', { error: e });
      }
    }
    // The outgoing mentor (#1801). They are told the pairing ended and who it
    // was with — never WHY. `rematchReason` and `rematchNote` are not even read
    // on this path (see the request's `select` above): a candid reason only
    // stays candid if it is not read back by the person it is about, and a
    // mentor who suspects it will be forwarded writes nothing candid either.
    if (replaced) {
      const outgoing = replaced.mentor;
      await notify(
        outgoing.id,
        'mentorship_request.rematchMentorNotice',
        { menteeName: req.mentee.fullName },
        '/mentor'
      );
      if (
        outgoing.email &&
        emailAllowed(outgoing, 'mentorship') &&
        emailGroupAllowedForCategory(outgoing, 'mentorship-decision')
      ) {
        try {
          await sendRematchMentorNoticeEmail({
            mentorName: outgoing.fullName,
            menteeName: req.mentee.fullName,
            orgId: outgoing.orgId,
            locale: outgoing.preferredLanguage,
            userId: outgoing.id,
          });
        } catch (e) {
          logger.error('Re-match mentor notice email failed', { error: e });
        }
      }
    }
    await logActivity({
      action: 'mentorship_request.decided',
      actorId,
      actorEmail: actorEmail ?? null,
      targetType: 'mentorship_request',
      targetId: req.id,
      detail: replaced
        ? `approved · re-match · mentor ${mentorId} · replaced relation ${replaced.id}`
        : `approved · mentor ${mentorId}`,
      request,
    });
    return {
      status: 200,
      body: { ok: true, relationId: relation.id, replacedRelationId: replaced?.id ?? null, warnings },
    };
  }

  await prisma.mentorshipRequest.update({
    where: { id: req.id },
    data: { status: 'REJECTED', decidedById: actorId, decidedAt: new Date() },
  });
  await logActivity({
    action: 'mentorship_request.decided',
    actorId,
    actorEmail: actorEmail ?? null,
    targetType: 'mentorship_request',
    targetId: req.id,
    detail: req.replacesRelationId ? `rejected · re-match · relation ${req.replacesRelationId}` : 'rejected',
    request,
  });
  // Rejecting a re-match changes nothing about the existing pairing — it stays
  // live, and the mentee is told exactly that rather than "your request could
  // not be approved", which would read as having been cut loose. The outgoing
  // mentor is not notified at all: nothing happened to them.
  await notify(
    req.menteeId,
    req.replacesRelationId ? 'mentorship_request.rematchRejected' : 'mentorship_request.rejected',
    {},
    '/portal'
  );
  if (
    req.mentee.email &&
    emailAllowed(req.mentee, 'mentorship') &&
    emailGroupAllowedForCategory(req.mentee, 'mentorship-decision')
  ) {
    try {
      await sendMentorshipDecisionEmail({
        fullName: req.mentee.fullName,
        approved: false,
        orgId: req.mentee.orgId,
        userId: req.menteeId,
      });
    } catch (e) {
      logger.error('Mentorship rejection email failed', { error: e });
    }
  }
  return { status: 200, body: { ok: true } };
}
