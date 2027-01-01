import { dateText } from '@/lib/dateInput';
import { NextResponse } from 'next/server';
import { isParticipant } from '@/lib/relationParticipants';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { actorFromSession, can, dispatcherMay, sessionCan } from '@/lib/authz';
import { relationSubject } from '@/lib/authzRule';
import { prisma } from '@/lib/prisma';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { parseEndDate, relationScheduleFields, scheduleOnProgrammeJoin } from '@/lib/relationSchedule';
import { relationScheduleDefaults } from '@/lib/relationScheduleDefaults';
import { commitStageMove, lockForStageMove, recordStageMove, stageMoveData } from '@/lib/stageMove';
import { AlreadyMentoredError, alreadyMentoredBody } from '@/lib/activeMentorship';
import { withTenantScope } from '@/lib/orgContext';
import { getLocale } from '@/i18n/server';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { agreementBlockFor } from '@/lib/mentoringAgreement';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { RELATION_TARGETS, TARGET_ADMIN_ONLY, refuseForeignTargets } from '@/lib/relationTargets';
import { isPendingActivation } from '@/lib/menteeAccount';
import { isStageTransition, validateDropoffReason, validateEmploymentAttribution } from '@/lib/stageChange';
import { canTransition } from '@/lib/stageGate';
import { funnelEnteredAtForKindChange, isEmploymentAttribution, isRelationKind } from '@/lib/placementKind';
import { nextActionPatch, parseNextActionDate, parseNextActionNote, parseNextActionTime, stripNextActionFor } from '@/lib/nextActionRule';
import { HANDOFF_ACTIONS, followUpNoteMissing, nextActionTypeFor } from '@/lib/leadHandoffRule';
import { handoffActionLabelsByLocale } from '@/lib/handoffLabels';
import { followUpEventFor } from '@/lib/followUpEventRule';
import { followUpEventWrite } from '@/lib/followUpEvents';
import { applyImagePlan, clearCurrentImages, planFollowUpImages } from '@/lib/followUpImages';
import { logger } from '@/lib/logger';
import { logActivity } from '@/lib/activity';
import { correctPlacements } from '@/lib/placementLedger';

// No `status` here any more (#1770): a pairing's state moves only through
// POST /api/mentorship/[id]/lifecycle, which derives `status` from it. A body
// that still sends one is refused below rather than silently ignored.
const updateRelationSchema = z.object({
  // Stage key is a free string now (#747) so tenants can use their own stages;
  // the UI only offers the tenant's resolved stages. Bounded to the PipelineStage
  // key constraint.
  pipelineStatus: z.string().min(1).max(60).optional(),
  // The stage the screen showed when the move was chosen (#4914). A record that
  // stands elsewhere by now is not moved: a board open since the morning would
  // take back a colleague's move without either of them noticing.
  expectedStage: z.string().min(1).max(60).optional(),
  companyId: z.string().nullable().optional(),
  projectId: z.string().nullable().optional(),
  cohortId: z.string().nullable().optional(),
  stageDeadline: dateText.nullable().optional(),
  // Drop-off reason (#810) — required by validateDropoffReason() below when
  // pipelineStatus moves into a negative/off-path stage. z.string() + a
  // central whitelist (src/lib/dropoffReasons.ts), never z.enum.
  reasonCode: z.string().max(40).optional(),
  reasonNote: z.string().max(2000).optional(),
  // The owner's next step (#2563). Loose here on purpose — the shape rules
  // (date-only, a real calendar day, note width) live in lib/nextActionRule.ts
  // and are applied below, so this route and any later writer share them.
  nextActionAt: z.string().nullable().optional(),
  nextActionNote: z.string().nullable().optional(),
  // What the step is (#3900), one of HANDOFF_ACTIONS; absent = read from the
  // note's label (nextActionTypeFor), null = not stated.
  nextActionType: z.enum(HANDOFF_ACTIONS).nullable().optional(),
  // Optional time of day, "HH:MM" (#3901); null / '' = the whole day. The
  // shape is checked by parseNextActionTime below, with the day's own rules.
  nextActionTime: z.string().nullable().optional(),
  // Sent with a clearing write by the panel's "Complete" (#3819): the history
  // line says "completed" rather than "cleared". Ignored on any other write.
  nextActionCompleted: z.boolean().optional(),
  // The follow-up's images (#3931), as the form holds them: the ones to keep
  // and the caller's own drafts to attach. Absent = images untouched.
  nextActionImageIds: z.array(z.string().min(1).max(40)).max(10).optional(),
  // The pair's promised meeting cadence, in weeks (#2014); null clears it.
  // Read by src/lib/meetingCadence.ts — "on cadence" means met within it.
  expectedMeetingIntervalWeeks: z.number().int().min(1).max(52).nullable().optional(),
  // When the pairing is meant to end (#1784), a calendar day; null clears it.
  // An edit is a correction, never an extension: durationExtendedCount moves
  // only through POST /api/mentorship/[id]/extend.
  expectedEndDate: relationScheduleFields.expectedEndDate,
  // What the relation is for (#1503): PLACEMENT | COACHING. ADMIN only, and a
  // whitelist (src/lib/placementKind.ts), never z.enum.
  kind: z.string().max(16).optional(),
  // Whose outcome a hire is (#1503); null clears it. Whitelisted below.
  employmentAttribution: z.string().max(24).nullable().optional(),
});

class StageMovedMeanwhile extends Error {}

function stageMovedMeanwhile(currentStage: string | null) {
  return NextResponse.json(
    { error: 'The stage was changed in the meantime', code: 'stage_moved_meanwhile', currentStage },
    { status: 409 },
  );
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const session = await getServerSession(authOptions);

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    // Admin reach from the permission rule, not the role string (#1571).

    return await withTenantScope(session, async () => {
      // Scoped to the caller's tenant by hand (#2613, the #2542 pattern): with
      // MT_ENFORCE_ISOLATION off, another tenant's ADMIN opened this by id.
      // Another tenant's relation answers exactly like a missing one.
      const relation = await prisma.mentorshipRelation.findFirst({
        where: withinTenant({ id }, await tenantWhere(session)),
        include: {
          mentor: { select: { id: true, fullName: true, email: true, department: true } },
          mentee: {
            select: {
              id: true,
              fullName: true,
              email: true,
              // Only to derive `pendingActivation` below — destructured out
              // before the response so the column never reaches a client.
              password: true,
              university: true,
              graduationYear: true,
              skills: true,
              phone: true,
              whatsapp: true,
              city: true,
              birthDate: true,
              // The merged referrer (#1296): the person or the source who
              // brought this mentee in, plus the legacy free text for records
              // typed before the merge.
              referralSource: true,
              referredBy: { select: { fullName: true } },
              source: { select: { name: true } },
              cvUrl: true,
              // Only to derive `stageClockPaused` below — destructured out
              // before the response, like `password` above (#1724).
              reEngageAt: true,
            },
          },
          // Was `company: true` — every Company scalar, so `contactEmail`,
          // `address`, `description` and `quota` shipped to the relation's
          // MENTEE and MENTOR alike. Those are the exact columns #2431 scopes
          // `/api/companies` for, and every consumer of this payload
          // (admin/candidates/[id], mentor/mentees/[id], the two boards) reads
          // only `id`, `name` and `industry`. The mentee's own view of their
          // placement company, contact address included, is the portal journey
          // page — a deliberate render there, not a scalar dump here.
          company: { select: { id: true, name: true, industry: true } },
          interactions: { orderBy: { date: 'desc' } },
          statusChanges: {
            orderBy: { createdAt: 'desc' },
            include: { changedBy: { select: { fullName: true } } },
          },
        },
      });

      if (!relation) {
        return NextResponse.json({ error: 'Relation not found' }, { status: 404 });
      }

      // The pair, or a seat beyond it — a group's third member reads the
      // relation they are in (#1804).
      // The relation is the subject (#1577): a PROGRAM_ADMIN reaches it only
      // through a grant naming its cohort or company; out of scope it is a
      // plain non-participant and gets the 403 below.
      const isAdmin = await sessionCan(session, 'program.read', relationSubject(relation));
      const isAuthorized = isAdmin || (await isParticipant(relation, session.user.id));

      if (!isAuthorized) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }

      // Surface the linked company's shortlist signal (EPIC: company shortlist)
      // to the mentor/admin viewing this relation.
      const companyInterest = relation.companyId
        ? await prisma.companyInterest.findFirst({
            where: { companyId: relation.companyId, menteeId: relation.menteeId, requisitionId: null },
          })
        : null;

      // A mentee the mentor typed in has a sentinel where the hash goes and can
      // never sign in; the detail page offers to fix the address and send the
      // activation link (#1123). The sentinel itself stays server-side.
      const { password: menteePassword, reEngageAt, ...mentee } = relation.mentee;

      // The re-engagement pool (#834) reaching the stage clock in the header:
      // somebody agreed a "we'll write in September" date with this mentee, so
      // the chip shows the days but never a breach — the same people the admin
      // aging report keeps out of its overdue list. Only the boolean ships, and
      // only to the roles that can already list the pool (GET /api/re-engagement).
      const seesPool = isAdmin || session.user.role === 'MENTOR';

      // The mentoring agreement (#1792), for the two detail screens without a
      // second request. Informational only: nothing on either screen is
      // disabled by a missing acceptance — it is a prompt and a report line.
      const hasMentorship = (await shellCapabilities(relation.orgId)).includes('mentorship');
      const agreement = hasMentorship
        ? await agreementBlockFor(relation.id, session.user.id, await getLocale())
        : null;

      return NextResponse.json({
        agreement,
        relation: {
          // The next-action note is the owner's prose about the mentee (#2563):
          // the mentee reads this same route, so the three columns ship only to
          // the owner and ADMIN.
          ...stripNextActionFor(session.user, relation),
          statusChanges: relation.statusChanges.filter((change) =>
            isStageTransition(change.fromStatus, change.toStatus)
          ),
          // A marketing lead is a record, never a login: no activation offer
          // (docs/integrations/klaviyo.md § Who owns a new lead).
          mentee: { ...mentee, pendingActivation: hasMentorship && isPendingActivation({ password: menteePassword }) },
          companyInterest,
          ...(seesPool ? { stageClockPaused: reEngageAt != null } : {}),
        },
      });
    });
  } catch (error) {
    logger.error('Get mentorship error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const session = await getServerSession(authOptions);

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    // Admin reach from the permission rule, not the role string (#1571).
    const actor = await actorFromSession(session);

    return await withTenantScope(session, async () => {
      const relation = await prisma.mentorshipRelation.findFirst({
        where: withinTenant({ id }, await tenantWhere(session)),
      });

      if (!relation) {
        return NextResponse.json({ error: 'Relation not found' }, { status: 404 });
      }

      // The relation is the subject (#1577), as in GET above.
      const isAdmin = !!actor && (await can(actor, 'relation.write', relationSubject(relation), session));
      // The owner — or the org's sales dispatcher, AS an owner (#3656): the
      // admin-only fields below still ask `isAdmin`, which a dispatcher is not.
      const isAuthorized =
        isAdmin || relation.mentorId === session.user.id || dispatcherMay(actor, 'relation.write', relation.orgId);

      if (!isAuthorized) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }

      const body = await request.json().catch(() => null);
      if (body && typeof body === 'object' && 'status' in body) {
        return NextResponse.json(
          { error: 'Use POST /api/mentorship/[id]/lifecycle to change the state', code: 'use_lifecycle_endpoint' },
          { status: 400 }
        );
      }
      const parsed = updateRelationSchema.safeParse(body);

      if (!parsed.success) {
        return NextResponse.json(
          { error: 'Validation failed', details: z.flattenError(parsed.error) },
          { status: 400 }
        );
      }

      const {
        stageDeadline, reasonCode, reasonNote, pipelineStatus, expectedStage, nextActionAt, nextActionNote, nextActionType, nextActionTime, nextActionCompleted, nextActionImageIds,
        kind, employmentAttribution, expectedEndDate, ...rest
      } = parsed.data;

      // Kind (#1503): reclassifying a relation moves it in or out of every
      // placement count, so only an ADMIN may, checked here (not by hiding a
      // control). Echoing the current value stays a no-op for anyone.
      const kindChanging = kind !== undefined && kind !== relation.kind;
      if (kindChanging) {
        if (!isAdmin) {
          return NextResponse.json({ error: 'Only an admin can change the relation kind', code: 'kind_admin_only' }, { status: 403 });
        }
        if (!isRelationKind(kind)) {
          return NextResponse.json({ error: 'Unknown kind', code: 'invalid_kind' }, { status: 400 });
        }
      }
      if (employmentAttribution != null && !isEmploymentAttribution(employmentAttribution)) {
        return NextResponse.json({ error: 'Unknown employmentAttribution', code: 'invalid_attribution' }, { status: 400 });
      }

      // Parsed before anything is written, like the drop-off reason below.
      const parsedNextAt = nextActionAt !== undefined ? parseNextActionDate(nextActionAt) : null;
      if (parsedNextAt && !parsedNextAt.ok) {
        return NextResponse.json({ error: 'Invalid next action date', code: parsedNextAt.error }, { status: 400 });
      }
      const parsedNextNote = nextActionNote !== undefined ? parseNextActionNote(nextActionNote) : null;
      if (parsedNextNote && !parsedNextNote.ok) {
        return NextResponse.json({ error: 'Next action note is too long', code: parsedNextNote.error }, { status: 400 });
      }
      const parsedNextTime = nextActionTime !== undefined ? parseNextActionTime(nextActionTime) : null;
      if (parsedNextTime && !parsedNextTime.ok) {
        return NextResponse.json({ error: 'Invalid next action time', code: parsedNextTime.error }, { status: 400 });
      }
      // The hand-off's rule, on this write too (#3903): `other` IS the words, so
      // a step marked `other` needs some — the note sent, else the one stored.
      if (
        nextActionType !== undefined &&
        followUpNoteMissing(nextActionType, parsedNextNote?.ok ? parsedNextNote.value : relation.nextActionNote)
      ) {
        return NextResponse.json({ error: 'Write what should happen', code: 'note_required' }, { status: 400 });
      }
      const stageChanging = !!pipelineStatus && isStageTransition(relation.pipelineStatus, pipelineStatus);
      if (stageChanging && expectedStage && expectedStage !== relation.pipelineStatus) {
        return stageMovedMeanwhile(relation.pipelineStatus);
      }

      // Re-pointing the relation at a company, project or cohort (#2613, #2618)
      // is an ADMIN decision in every vertical: each grants the owner something
      // (an account in /sales/accounts, a seat on a project's team — see
      // src/lib/relationTargets.ts). No non-admin screen sends these; echoing
      // the current value stays a no-op. The role check runs first, so an owner
      // learns nothing about which ids exist. The admin's target must be in
      // their own tenant — the org middleware scopes only the top-level
      // `where`, so an unchecked id attached another tenant's row.
      const retargeted = RELATION_TARGETS.filter(
        (target) => rest[target] !== undefined && rest[target] !== relation[target]
      );
      if (retargeted.length > 0) {
        if (!isAdmin) {
          return NextResponse.json(TARGET_ADMIN_ONLY[retargeted[0]], { status: 403 });
        }
        const refused = await refuseForeignTargets(
          session,
          Object.fromEntries(retargeted.map((target) => [target, rest[target]]))
        );
        if (refused) return refused;
        // The relation AFTER the move must be in the admin's scope too
        // (#1577): a PROGRAM_ADMIN cannot hand a relation to a cohort or a
        // company it does not hold, nor strip the cohort that put it in reach.
        const after = relationSubject({ ...relation, ...Object.fromEntries(retargeted.map((t) => [t, rest[t]])) });
        if (!(await can(actor!, 'relation.write', after, session))) {
          return NextResponse.json({ error: 'Outside your program scope', code: 'outside_scope' }, { status: 403 });
        }
      }

      // Validate the drop-off reason BEFORE writing anything — a rejected
      // reason must never leave the relation moved with no audit trail behind it.
      if (stageChanging) {
        const reasonCheck = await validateDropoffReason({
          orgId: relation.orgId,
          toStatus: pipelineStatus!,
          reasonCode,
          reasonNote,
        });
        if (!reasonCheck.ok) {
          return NextResponse.json({ error: reasonCheck.error }, { status: 400 });
        }
        // The hire-stage attribution rule (#1503) — not enforced until the UI
        // sends it (EMPLOYMENT_ATTRIBUTION_REQUIRED), but every move asks it.
        const attributionCheck = await validateEmploymentAttribution({
          orgId: relation.orgId,
          toStatus: pipelineStatus!,
          attribution: employmentAttribution,
        });
        if (!attributionCheck.ok) {
          return NextResponse.json({ error: attributionCheck.error, code: 'invalid_attribution' }, { status: 400 });
        }
        // The stage's entry gate (#1589): who may move it there, and what must
        // be true first. Open unless the tenant configured one; never gates a
        // backwards or off-path move.
        const gate = await canTransition({ actor, session }, relation, pipelineStatus!, await getLocale());
        if (gate) {
          return NextResponse.json({ error: 'stage_gate_blocked', gate }, { status: 409 });
        }
      }

      const data: Prisma.MentorshipRelationUncheckedUpdateInput = {
        ...rest,
        // The stage columns come from the shared write path (#2658): the stage,
        // and the trial window a move into TRIAL_ACTIVE stamps (#2551).
        ...(stageChanging ? await stageMoveData(relation, pipelineStatus!) : {}),
      };
      if (kindChanging && isRelationKind(kind)) {
        data.kind = kind;
        const entered = funnelEnteredAtForKindChange(relation.kind, kind, new Date());
        if (entered !== undefined) data.funnelEnteredAt = entered;
      }
      if (employmentAttribution !== undefined) data.employmentAttribution = employmentAttribution;
      if (expectedEndDate !== undefined) {
        const end = expectedEndDate === null ? null : parseEndDate(expectedEndDate);
        if ((end?.getTime() ?? null) !== (relation.expectedEndDate?.getTime() ?? null)) {
          data.expectedEndDate = end;
          // A new end date gets its own single ending-soon nudge (#1786).
          data.endingSoonNotifiedAt = null;
        }
      }
      // Joining a programme (#1784): what the pair has not agreed yet comes
      // from the programme's defaults — never over an agreement already made.
      if (retargeted.includes('cohortId') && rest.cohortId) {
        Object.assign(
          data,
          scheduleOnProgrammeJoin(
            relation,
            { expectedEndDate, expectedMeetingIntervalWeeks: rest.expectedMeetingIntervalWeeks },
            await relationScheduleDefaults(relation.orgId, rest.cohortId),
          ),
        );
      }
      if (stageDeadline !== undefined) {
        data.stageDeadline = stageDeadline ? new Date(stageDeadline) : null;
        // A fresh deadline (or cleared) re-arms the overdue reminder.
        data.deadlineReminderSentAt = null;
      }
      // Independent of the stage SLA (#2563): a stage change in this same
      // request neither reads nor clears these, and moving the date re-arms
      // its one reminder (nextActionPatch).
      // What the step is (#3900): the pick when one is sent, else what the new
      // note's label says; untouched when neither the pick nor the note is sent.
      const nextNote = parsedNextNote?.ok ? parsedNextNote.value : undefined;
      const followUp = nextActionPatch(relation, {
        nextActionAt: parsedNextAt?.ok ? parsedNextAt.value : undefined,
        nextActionNote: nextNote,
        nextActionType:
          nextActionType !== undefined
            ? nextActionType
            : nextNote !== undefined
              ? nextActionTypeFor(null, nextNote, handoffActionLabelsByLocale())
              : undefined,
        nextActionTime: parsedNextTime?.ok ? parsedNextTime.value : undefined,
      });
      Object.assign(data, followUp);
      // The history line of this follow-up edit (#3819), if it changed one.
      const followUpEvent = followUpEventFor(
        { at: relation.nextActionAt, note: relation.nextActionNote },
        {
          at: followUp.nextActionAt !== undefined ? followUp.nextActionAt : relation.nextActionAt,
          note: followUp.nextActionNote !== undefined ? followUp.nextActionNote : relation.nextActionNote,
        },
        { completed: nextActionCompleted === true }
      );

      // The follow-up's images (#3931): cleared with the follow-up; otherwise the
      // set the form names (followUpImageRule.ts planImageSet).
      const now = new Date();
      const followUpCleared = followUp.nextActionAt === null && followUp.nextActionNote === null;
      let imageOps: ((db?: Prisma.TransactionClient) => Prisma.PrismaPromise<unknown>[]) | null = null;
      if (followUpCleared) {
        imageOps = (db) => [clearCurrentImages(id, now, db)];
      } else if (nextActionImageIds !== undefined) {
        const plan = await planFollowUpImages(id, nextActionImageIds, session.user.id);
        if (!plan.ok) return NextResponse.json({ error: 'Invalid images', code: plan.error }, { status: 400 });
        if (plan.attach.length || plan.clear.length) imageOps = (db) => applyImagePlan(plan, now, undefined, db);
      }
      if (Object.keys(data).length === 0 && imageOps) {
        await prisma.$transaction(imageOps());
        return NextResponse.json({ relation, changed: true });
      }

      // A stage-only request that selects the current value is a successful
      // no-op. Avoid issuing an empty UPDATE while keeping existing clients'
      // `res.ok` contract intact.
      if (Object.keys(data).length === 0) {
        return NextResponse.json({ relation, changed: false });
      }

      const move = {
        relation,
        toStatus: pipelineStatus!,
        actor: { id: session.user.id, email: session.user.email },
        reasonCode,
        reasonNote,
      };
      // One transaction: the columns, the follow-up's history line and images,
      // and a stage move's history row and event (#1680) land together or not
      // at all. `relation` still holds the pre-update row, so `move` carries the
      // old stage.
      const tenant = await tenantWhere(session);
      const updated = await prisma.$transaction(async (tx) => {
        if (stageChanging) {
          await lockForStageMove(tx, move);
          // Two moves at the same moment: the second one finds the stage gone.
          const { count } = await tx.mentorshipRelation.updateMany({
            where: withinTenant({ id, pipelineStatus: relation.pipelineStatus }, tenant),
            data: { pipelineStatus: pipelineStatus! },
          });
          if (count === 0) throw new StageMovedMeanwhile();
        }
        const row = await tx.mentorshipRelation.update({
          where: { id },
          data,
          include: {
            mentor: { select: { id: true, fullName: true, email: true } },
            mentee: { select: { id: true, fullName: true, email: true } },
            company: { select: { id: true, name: true } },
          },
        });
        if (followUpEvent) {
          await followUpEventWrite({ relationId: id, facts: followUpEvent, recordUpdatedAt: relation.updatedAt, actorId: session.user.id }, tx);
        }
        for (const op of imageOps?.(tx) ?? []) await op;
        if (stageChanging) await commitStageMove(tx, move);
        return row;
      }).catch((error) => {
        if (error instanceof StageMovedMeanwhile) return null;
        throw error;
      });
      if (!updated) {
        const now = await prisma.mentorshipRelation.findFirst({ where: withinTenant({ id }, tenant), select: { pipelineStatus: true } });
        return stageMovedMeanwhile(now?.pipelineStatus ?? null);
      }

      // What the pairing is attached to, and until when: no other record says who changed it (#4917).
      const day = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;
      const changes = [
        { field: 'company', from: relation.companyId, to: updated.companyId },
        { field: 'cohort', from: relation.cohortId, to: updated.cohortId },
        { field: 'project', from: relation.projectId, to: updated.projectId },
        { field: 'kind', from: relation.kind, to: updated.kind },
        { field: 'endDate', from: day(relation.expectedEndDate), to: day(updated.expectedEndDate) },
      ].filter((c) => c.from !== c.to);
      if (changes.length > 0) {
        await logActivity({
          action: 'relation.updated',
          actorId: session.user.id,
          actorEmail: session.user.email ?? null,
          targetType: 'relation',
          targetId: id,
          orgId: relation.orgId,
          detail: JSON.stringify({ changes }),
          request,
        });
      }

      // The activity entry and the notification/SLA effects, after the commit.
      if (stageChanging) {
        // A deadline set by hand in this request is not overwritten with the
        // stage's default (#817).
        await recordStageMove({ ...move, deadlineSetByCaller: stageDeadline !== undefined });
      } else if (kindChanging || employmentAttribution !== undefined || rest.companyId !== undefined) {
        // A stage move reconciles the ledger by its event; these facts have none.
        await correctPlacements([id]);
      }

      return NextResponse.json({ relation: updated });
    });
  } catch (error) {
    // Out of DEAL_LOST, but the lead has another open record by now (#2847, #419).
    if (error instanceof AlreadyMentoredError) {
      return NextResponse.json(await alreadyMentoredBody(prisma, error.existingRelationId), { status: 409 });
    }
    logger.error('Update mentorship error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
