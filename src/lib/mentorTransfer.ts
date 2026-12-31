import { ownedRecordLink } from '@/lib/ownedRecordLink';
import { prisma } from '@/lib/prisma';
import { Prisma } from '@prisma/client';
import { logActivity } from '@/lib/activity';
import { inCallerTenant } from '@/lib/tenantFilter';
import { notify } from '@/lib/notify';
import { emailAllowed } from '@/lib/notificationPrefs';
import { emailGroupAllowedForCategory } from '@/lib/emailGroups';
import {
  sendMentorAssignedEmail,
  sendMenteeAssignedEmail,
  sendRematchMentorNoticeEmail,
} from '@/services/emailService';
import { mentorLoadWarnings } from '@/lib/mentorLoadWarnings';
import {
  findActiveMentorship,
  lockMentees,
  ALREADY_MENTORED_ERROR,
  AlreadyMentoredError,
} from '@/lib/activeMentorship';
import { ENDED_REASSIGNED, effectiveLifecycleState, type AdminEndReasonCode } from '@/lib/relationLifecycle';
import { endRelation, RELATION_CHANGED_BODY, RelationChangedError } from '@/lib/relationEnd';
import { raiseLifecycleChanged } from '@/lib/lifecycleEvents';
import { emit } from '@/lib/events/emit';
import { carrySeats, openSeatsOf, repointMentorSeat } from '@/lib/relationParticipants';
import { carriedOverFields, hasRelationHistory } from '@/lib/relationHistory';
import { SALES_HANDOFF_REASON } from '@/lib/leadHandoffRule';
import { logger } from '@/lib/logger';

// ---------------------------------------------------------------------------
// CHANGE THIS MENTEE'S MENTOR — one operation (#2289).
//
// Until this existed the only way to move a mentee from mentor A to mentor B
// was close-then-create: mark the relation COMPLETED, then assign the new
// mentor. Two unlinked writes, no reason recorded, and afterwards the record
// claims the first mentorship *finished successfully* — the same fake
// completion #1801 was filed to stop for the mentee-initiated case. The
// one-active-mentor guard (#419/#2283) then turned that into a visible dead
// end: assigning first answers 409, and nothing told the admin the sequence.
//
// There are two honest outcomes, and which one applies is a property of the
// DATA, not a choice the admin should have to make:
//
//   'corrected'   — the pairing has no history at all (no interaction, no
//                   message, no meeting, no goal, no evaluation, no stage move,
//                   …). Nothing happened under it, so nothing needs to be
//                   preserved: `mentorId` is repointed IN PLACE. This is the
//                   mis-assignment case — the admin picked the wrong name in
//                   the assign dialog — and it deserves a correction, not a
//                   closed relation standing as a record of a mentorship that
//                   never began. The audit trail is the ActivityLog entry.
//
//   'transferred' — the pairing HAS history. It is closed as ENDED_REASSIGNED
//                   with a reason, and a NEW relation is created for the
//                   incoming mentor, carrying `previousRelationId` back to it.
//
// Why 'transferred' never re-points `mentorId` on a relation that carries
// history: a logged meeting is attributed through `relation.mentorId`
// (`InteractionLog.authorId`, #3818, names the person only on rows written
// since, by a person — every older row carries none). Repointing
// it would silently credit every meeting mentor A ran to mentor B, and any
// per-mentor reporting built on `relation.mentorId` would report it. For the
// same reason NOTHING is moved between the two relations: every child row stays
// where it was written, and the chain column is what makes the predecessor
// readable instead of merely still existing somewhere (docs/mentor-transfer.md).
//
// What the new relation DOES carry forward is the mentee's own journey:
// `pipelineStatus`, `stageDeadline`, company, project, cohort and a marketing
// record's trial window (#2551) — one list, CARRIED_OVER_FIELDS in
// src/lib/relationHistory.ts, copied verbatim, never re-stamped. Resetting a
// hired-track candidate to the first stage because their mentor changed is a
// second falsehood, and the one the pipeline board would show everybody.
// ---------------------------------------------------------------------------

export type TransferMode = 'corrected' | 'transferred';

export interface TransferResult {
  status: number;
  body: Record<string, unknown>;
}

/** Roles that can hold either side of a mentorship — same list as POST /api/mentorship (#1141). */
const PARTICIPANT_ROLES = ['ADMIN', 'MENTOR', 'MENTEE'];

export async function transferMentorship(opts: {
  relationId: string;
  toMentorId: string;
  /**
   * An admin's reason, or the sales hand-off's own code (src/lib/leadHandoffRule.ts)
   * — the one caller outside the admin routes, which never offers it in a form.
   */
  reasonCode: AdminEndReasonCode | typeof SALES_HANDOFF_REASON;
  reasonNote?: string | null;
  actorId: string;
  actorEmail?: string | null;
  /**
   * The acting admin's org (the session's `orgId`) — REQUIRED, so no caller can
   * forget it (#2542 follow-up). A relation outside this tenant answers 404
   * exactly like a missing one, and the incoming mentor must be a member of
   * the relation's tenant. Null is the default org's, never a wildcard.
   */
  callerOrgId: string | null | undefined;
  request?: Request;
  /**
   * This call is ONE ROW of a batch (#2439 — POST /api/admin/candidates/bulk).
   *
   * A batch names the same incoming mentor on every row and usually drains one
   * outgoing mentor, so the two MENTOR notices below — each with an e-mail —
   * would reach the same person once per row, up to 200 times. That is the
   * storm the sibling `advanceStage` branch keeps a `notifiedMentees` set to
   * prevent, and burst mail to one mailbox is a standing constraint here
   * (docs/dormant-first-contacts.md; the P2024 note in emailService.ts).
   *
   * When set, neither mentor gets the per-row notification or e-mail — the
   * caller sends ONE summary notification per mentor after the batch, because
   * it is the only place that knows the totals. The MENTEE still gets both:
   * that is a different person on every row, one notice each, and telling
   * somebody their mentor changed is not optional.
   *
   * Nothing about the WRITE changes — same transaction, same guard, same audit
   * row. This only decides who is told, and how often.
   */
  batched?: boolean;
  /**
   * Tell the MENTEE nothing — neither the in-app row nor the mail. Only the
   * sales hand-off sets it: there the mentee is a LEAD (a prospect, often with
   * no login at all), and which rep works the deal inside the seller's team is
   * not something to announce to them. Every mentorship caller leaves it off,
   * because there telling somebody their mentor changed is not optional.
   */
  quietMentee?: boolean;
}): Promise<TransferResult> {
  const { relationId, toMentorId, reasonCode, actorId, actorEmail, request } = opts;
  const reasonNote = opts.reasonNote?.trim() || null;
  const batched = opts.batched === true;
  const quietMentee = opts.quietMentee === true;

  const relation = await prisma.mentorshipRelation.findUnique({
    where: { id: relationId },
    select: {
      id: true,
      orgId: true,
      status: true,
      lifecycleState: true,
      mentorId: true,
      menteeId: true,
      companyId: true,
      contactId: true,
      projectId: true,
      cohortId: true,
      pipelineStatus: true,
      stageDeadline: true,
      stageDeadlineRemainingDays: true,
      trialStartedAt: true,
      trialEndsAt: true,
      contractEndsAt: true,
      kind: true,
      employmentAttribution: true,
      funnelEnteredAt: true,
      relationType: true,
      expectedEndDate: true,
      expectedMeetingIntervalWeeks: true,
      durationExtendedCount: true,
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
      mentee: {
        select: {
          id: true,
          fullName: true,
          email: true,
          orgId: true,
          emailNotifications: true,
          notificationPrefs: true,
        },
      },
      // Spelled out rather than derived from RELATION_HISTORY_COUNTS: Prisma's
      // `_count` select is a typed literal, and a computed object would need a
      // cast — which is how a renamed relation becomes a silent `undefined`
      // (read as "no history") instead of a compile error. The unit test pins
      // the two lists against each other.
      _count: {
        select: {
          interactions: true,
          statusChanges: true,
          meetings: true,
          messages: true,
          evaluations: true,
          goals: true,
          meetingRequests: true,
          questions: true,
          relationNotes: true,
          offers: true,
          weeklyReports: true,
        },
      },
    },
  });
  // Another tenant's relation does not exist for this caller: with
  // MT_ENFORCE_ISOLATION off nothing else scopes the lookup above.
  if (!relation || !(await inCallerTenant(relation.orgId, opts.callerOrgId))) {
    return { status: 404, body: { error: 'Relation not found' } };
  }
  // Only a live pairing can be handed over. A closed one is reopened (PUT
  // /api/mentorship/[id]) or replaced by a fresh assignment — this operation
  // must not be a second way to resurrect one.
  if (relation.status !== 'ACTIVE') {
    return { status: 409, body: { error: 'The mentorship is not active', code: 'inactive_relation' } };
  }
  if (toMentorId === relation.mentorId) {
    return { status: 400, body: { error: 'Pick a different mentor', code: 'same_mentor' } };
  }
  if (toMentorId === relation.menteeId) {
    return { status: 400, body: { error: 'A user cannot mentor themselves', code: 'self_mentor' } };
  }

  // A group's other mentees change mentor too (#1804). Empty for a one-to-one.
  const seatedMentees = (await openSeatsOf(prisma, relation.id)).filter((s) => s.role === 'MENTEE').map((s) => s.user);
  if (seatedMentees.some((u) => u.id === toMentorId)) {
    return { status: 400, body: { error: 'A user cannot mentor themselves', code: 'self_mentor' } };
  }

  const incoming = await prisma.user.findUnique({
    where: { id: toMentorId },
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
    },
  });
  // The incoming mentor must belong to the relation's tenant: handing one
  // tenant's mentee to another tenant's mentor is the leak in write form.
  if (
    !incoming ||
    !incoming.isActive ||
    !PARTICIPANT_ROLES.includes(incoming.role) ||
    !(await inCallerTenant(incoming.orgId, relation.orgId))
  ) {
    return { status: 400, body: { error: 'Invalid mentor', code: 'invalid_mentor' } };
  }

  // Advisory only, exactly like POST /api/mentorship and the request-approval
  // path: a full or paused mentor is still a valid destination — an admin
  // moving a mentee off a mentor who left has to put them somewhere. Counted
  // before the write, so it describes the load going in.
  const warnings = await mentorLoadWarnings(toMentorId, incoming);

  // No plan gate (#547) anywhere above, same reasoning as an approved re-match:
  // the tenant's ACTIVE relation count is unchanged — one closes as the other
  // opens — so a tenant at its limit can still fix a wrong assignment or
  // replace a mentor who left. Refusing here would strand the mentee on the
  // wrong mentor.

  // Which of the two outcomes applies, decided from the pairing's own rows and
  // nothing else (src/lib/relationHistory.ts).
  const mode: TransferMode = hasRelationHistory(relation._count) ? 'transferred' : 'corrected';

  // One transaction for both shapes. The guard is re-asked INSIDE it
  // (src/lib/activeMentorship.ts takes a TransactionClient for exactly this),
  // with `exceptRelationId` because THIS relation is part of the comparison —
  // and a rollback is what keeps the mentee from ending up with two live
  // mentors or with none. That indivisibility is the whole point of the
  // operation: close-then-create over two HTTP requests has a window where
  // neither is true.
  let createdId: string | null = null;
  try {
    createdId = await prisma.$transaction(async (tx) => {
      await lockMentees(tx, [relation.menteeId, ...seatedMentees.map((u) => u.id)]);
      const other = await findActiveMentorship(tx, relation.menteeId, { exceptRelationId: relation.id });
      if (other) throw new AlreadyMentoredError(relation.menteeId, other.id);

      if (mode === 'corrected') {
        // `status: 'ACTIVE'` in the where is the serializer for this row: a
        // concurrent close (Mark complete) makes this match zero rows and roll
        // the whole thing back, rather than quietly reviving a closed pairing.
        await tx.mentorshipRelation.update({
          where: { id: relation.id, status: 'ACTIVE' },
          // "Assigned to you" (#3874): the record came to its owner from someone.
          data: { mentorId: toMentorId, assignedAt: new Date(), assignedById: actorId, assignmentSeenAt: null },
        });
        await repointMentorSeat(tx, relation.id, relation.mentorId, toMentorId);
        return null;
      }

      const now = new Date();
      // The code, not the note: see `endReasonCode` in prisma/schema.prisma.
      // The note is audited below instead.
      if (!(await endRelation(tx, relation, { to: ENDED_REASSIGNED, reasonCode, reasonHidden: true, actorId, now }))) throw new RelationChangedError();
      const created = await tx.mentorshipRelation.create({
        data: {
          mentorId: toMentorId,
          menteeId: relation.menteeId,
          orgId: relation.orgId,
          // The mentee's journey follows the mentee (see the header): the board
          // must not show a hired-track candidate back at the first stage
          // because their mentor changed, and a running trial keeps the window
          // it was stamped with (#2551) — copied, never re-derived, so the
          // successor is not handed a fresh 30 days.
          ...carriedOverFields(relation),
          // A paused pairing keeps its deadline as remaining days (#1772); the
          // successor starts live, so it gets them back as a resume would.
          ...(relation.stageDeadline === null && relation.stageDeadlineRemainingDays !== null
            ? { stageDeadline: new Date(now.getTime() + relation.stageDeadlineRemainingDays * 86_400_000) }
            : {}),
          previousRelationId: relation.id,
          // "Assigned to you" (#3874).
          assignedAt: new Date(),
          assignedById: actorId,
        },
        select: { id: true, mentorId: true, menteeId: true },
      });
      await carrySeats(tx, relation.id, created);
      // The account's estimated value follows the journey too (#2422): it is
      // a property of the customer, not of the owner. Copied, not moved — the
      // closed predecessor keeps its own row, and the monthly series folds the
      // chain into one journey valued by its TIP (the newest link, even once
      // its estimate is cleared), so nothing is counted twice and the old copy
      // never comes back (src/lib/dealValue.ts). Same transaction, so a rolled
      // back transfer leaves no orphan estimate behind.
      const value = await tx.relationValue.findUnique({
        where: { relationId: relation.id },
        select: { valueMinor: true, currency: true, source: true, expectedCloseOn: true, probability: true },
      });
      if (value) {
        await tx.relationValue.create({
          data: { ...value, relationId: created.id, orgId: relation.orgId, updatedById: actorId },
        });
      }
      return created.id;
    });
  } catch (e) {
    if (e instanceof AlreadyMentoredError) {
      return { status: 409, body: { ...ALREADY_MENTORED_ERROR } };
    }
    if (e instanceof RelationChangedError) return { status: 409, body: { ...RELATION_CHANGED_BODY } };
    // Zero rows matched the `status: 'ACTIVE'` update — somebody closed the
    // pairing while this ran. Same answer as finding it closed up front.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025') {
      return { status: 409, body: { error: 'The mentorship is not active', code: 'inactive_relation' } };
    }
    throw e;
  }

  const newRelationId = createdId ?? relation.id;
  const outgoing = relation.mentor;
  const mentee = relation.mentee;

  // Everything below is deliberately outside the transaction: it must not run
  // if the write rolled back, and must not hold a transaction open across SMTP.
  //
  // `mentorship.transferred`, not `mentorship.created`: the latter would be a
  // lie in 'corrected' mode, where nothing was created (#1998). After the
  // commit, so a rolled-back transfer announces nothing.
  await emit(
    'mentorship.transferred',
    {
      relationId: newRelationId,
      previousRelationId: mode === 'transferred' ? relation.id : null,
      menteeId: relation.menteeId,
      fromMentorId: relation.mentorId,
      toMentorId,
      mode,
      reasonCode,
    },
    { orgId: relation.orgId, actor: { id: actorId, type: 'user' } },
  );
  // A handover also ENDS the old pairing; a correction moves no state.
  if (mode === 'transferred') {
    await raiseLifecycleChanged({ relationId: relation.id, orgId: relation.orgId, from: effectiveLifecycleState(relation), to: ENDED_REASSIGNED, reasonCode, actorId });
  }

  // The mentee. Told who their mentor is now — never the reason, which is the
  // admin's operational note and (in the `wrong_assignment` case) about the
  // admin's own slip.
  if (!quietMentee) {
    for (const person of [mentee, ...seatedMentees]) {
      await notify(person.id, 'mentorship.mentorChanged', { mentorName: incoming.fullName }, '/portal');
    }
  }
  // The incoming mentor gets the standard "a mentee was assigned to you" row —
  // the same one a direct assignment sends, because from their side that is
  // exactly what happened. No echo when the admin assigned themself (#886), and
  // none at all inside a batch: the caller sends one summary instead (`batched`).
  const recordLink = await ownedRecordLink({ id: newRelationId, orgId: relation.orgId });
  if (!batched && toMentorId !== actorId) {
    await notify(toMentorId, 'mentorship_request.menteeAssigned', { menteeName: mentee.fullName }, recordLink);
  }
  // The outgoing mentor. Two different truths, so two different messages: a
  // mis-assignment that was corrected never was their mentee, while a real
  // transfer ended a pairing they had been working. Never the reason, on the
  // same grounds #1801 keeps the re-match reason from them.
  if (!batched && outgoing.id !== actorId) {
    await notify(
      outgoing.id,
      mode === 'corrected' ? 'mentorship.assignmentCorrected' : 'mentorship.reassignedAway',
      { menteeName: mentee.fullName },
      '/mentor'
    );
  }

  for (const person of quietMentee ? [] : [mentee, ...seatedMentees]) {
    if (!person.email || !emailAllowed(person, 'mentorship') || !emailGroupAllowedForCategory(person, 'mentor-assigned')) continue;
    try {
      await sendMentorAssignedEmail({
        menteeName: person.fullName,
        mentorName: incoming.fullName,
        orgId: person.orgId,
        userId: person.id,
      });
    } catch (e) {
      logger.error('Mentor transfer mentee email failed', { error: e });
    }
  }
  if (
    !batched &&
    incoming.email &&
    toMentorId !== actorId &&
    emailAllowed(incoming, 'mentorship') &&
    emailGroupAllowedForCategory(incoming, 'mentee-assigned')
  ) {
    try {
      await sendMenteeAssignedEmail({
        mentorName: incoming.fullName,
        menteeName: mentee.fullName,
        orgId: incoming.orgId,
        userId: incoming.id,
        path: recordLink,
      });
    } catch (e) {
      logger.error('Mentor transfer incoming email failed', { error: e });
    }
  }
  // Only a real transfer mails the outgoing mentor, and it reuses the re-match
  // notice: its copy is "your mentorship with X has ended — they are
  // continuing with another mentor", which is true of both paths and says
  // nothing about who decided or why. A corrected mis-assignment gets the
  // in-app row above and no mail — there is no mentorship to tell them ended.
  if (
    !batched &&
    mode === 'transferred' &&
    outgoing.email &&
    outgoing.id !== actorId &&
    emailAllowed(outgoing, 'mentorship') &&
    emailGroupAllowedForCategory(outgoing, 'mentorship-decision')
  ) {
    try {
      await sendRematchMentorNoticeEmail({
        mentorName: outgoing.fullName,
        menteeName: mentee.fullName,
        orgId: outgoing.orgId,
        locale: outgoing.preferredLanguage,
        userId: outgoing.id,
      });
    } catch (e) {
      logger.error('Mentor transfer outgoing email failed', { error: e });
    }
  }

  // The reason CODE is an operational fact worth auditing, and in 'corrected'
  // mode this entry is the ONLY record that the wrong mentor was ever assigned
  // — the relation itself no longer says so. The free-text note rides along
  // because an admin wrote it about their own decision; it is not the mentee's
  // words (contrast the re-match note, which never leaves the admin queue).
  await logActivity({
    action: mode === 'corrected' ? 'mentorship.mentor_corrected' : 'mentorship.transferred',
    actorId,
    actorEmail: actorEmail ?? null,
    targetType: 'relation',
    targetId: newRelationId,
    detail:
      `mentee ${relation.menteeId} · ${relation.mentorId} → ${toMentorId} · reason ${reasonCode}` +
      (mode === 'transferred' ? ` · replaced relation ${relation.id}` : ' · in place') +
      (reasonNote ? ` · ${reasonNote}` : ''),
    request,
  });

  return {
    status: 200,
    body: {
      ok: true,
      mode,
      relationId: newRelationId,
      previousRelationId: mode === 'transferred' ? relation.id : null,
      mentorName: incoming.fullName,
      warnings,
    },
  };
}
