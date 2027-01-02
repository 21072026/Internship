import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { requireCapability } from '@/lib/capabilityGate';
import { authOptions } from '@/lib/auth';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { INTERVIEWER_WHERE } from '@/lib/interviewerWhere';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { withTenantScope } from '@/lib/orgContext';
import { criteriaByTemplate, resolveCriteria } from '@/lib/evaluationTemplates';
import { canRemindPanel, canSeeOtherScorecards, divergence, isPanelComplete, panelAverage } from '@/lib/interviewPanel';
import { blindLabel, isBlindFor } from '@/lib/blindReview';
import { resolveSetting } from '@/lib/settingsResolver';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { logActivity } from '@/lib/activity';
import { notifyEvent } from '@/lib/notifications/router';
import { findActiveMentorship } from '@/lib/activeMentorship';
import { sessionCan } from '@/lib/authz';
import { z } from 'zod';

// Panel detail — and the place blind scoring is actually enforced (#824).
//
// The response NEVER contains another interviewer's scores or comment unless
// canSeeOtherScorecards() says so. This is deliberately not a UI concern: this
// repo has already shipped a real leak by hiding data on the client instead of
// withholding it on the server (#740), and the e2e for this route asserts the
// RESPONSE BODY, not the screen.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const isAdmin = await sessionCan(session, 'company.read');
  // Reading a panel is not running it: an OBSERVER sees everything and may change nothing.
  const mayRun = await sessionCan(session, 'company.write');

  return await withTenantScope(session, async () => {
    const { id } = await params;
    // Inside the caller's tenant only (#3588): the middleware that would
    // narrow this lookup is off in every deployment (and `assertSameOrg()` was a
    // no-op with it until #3588). Another org's panel reads as missing.
    const panel = await prisma.interviewPanel.findFirst({
      where: withinTenant({ id }, await tenantWhere(session)),
      include: { members: true, scorecards: true, interviewRequest: { select: { status: true } }, meeting: { select: { status: true } } },
    });
    if (!panel) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const isMember = panel.members.some((m) => m.userId === session.user.id);
    // The subject's active mentor decides the outcome (#1846) — the same rule the
    // interview-request decision uses — and may read the panel for it.
    const activeMentorship = session.user.role === 'MENTOR' || isAdmin ? await findActiveMentorship(prisma, panel.subjectId) : null;
    const isSubjectsMentor = session.user.role === 'MENTOR' && activeMentorship?.mentorId === session.user.id;
    if (!isAdmin && !isMember && !isSubjectsMentor) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const state = panel.members.map((m) => ({
      userId: m.userId,
      submittedAt: panel.scorecards.find((s) => s.authorId === m.userId)?.submittedAt ?? null,
    }));
    const complete = isPanelComplete(state, panel.closedAt);
    const calledOff = panel.interviewRequest?.status === 'CANCELLED' || panel.meeting?.status === 'CANCELLED';
    const canDecide = complete && !panel.outcome && (mayRun || isSubjectsMentor);
    const reveal = canSeeOtherScorecards({
      members: state,
      closedAt: panel.closedAt,
      viewerId: session.user.id,
      viewerIsAdmin: isAdmin,
    });

    // The rubric snapshotted on the panel, or the org's current one when it
    // uses the built-ins.
    const criteria = panel.templateId
      ? (await criteriaByTemplate([panel.templateId]))[panel.templateId] ?? (await resolveCriteria(panel.orgId, 'MENTEE'))
      : await resolveCriteria(panel.orgId, 'MENTEE');

    const people = await prisma.user.findMany({
      where: { id: { in: [panel.subjectId, ...panel.members.map((m) => m.userId)] } },
      select: { id: true, fullName: true },
    });
    const nameOf = new Map(people.map((p) => [p.id, p.fullName]));

    const own = panel.scorecards.find((s) => s.authorId === session.user.id) ?? null;
    const submitted = panel.scorecards.filter((s) => s.submittedAt);

    // Blind review (#819): while an interviewer has not committed their own
    // scores, the candidate's identity is withheld — from the RESPONSE, not
    // just from the screen. A name that reaches the browser has already done
    // its anchoring work, whatever the UI chooses to paint.
    const blind = isBlindFor({
      enabled: await resolveSetting('blindReview', { orgId: await settingsOrgOf(session) }),
      viewerIsMember: isMember,
      viewerSubmitted: !!own?.submittedAt,
    });

    // Who has submitted is NOT a score, and the panel cannot function without
    // it — that is how everyone knows when the collection is done.
    const roster = state.map((s) => ({
      userId: s.userId,
      name: nameOf.get(s.userId) ?? null,
      submittedAt: s.submittedAt,
      isMe: s.userId === session.user.id,
    }));

    return NextResponse.json({
      panel: {
        id: panel.id,
        title: panel.title,
        // The id is withheld too: it addresses /p/<id> and the candidate page,
        // so leaving it behind would make the blinding one click deep.
        subjectId: blind ? null : panel.subjectId,
        subjectName: blind ? null : nameOf.get(panel.subjectId) ?? null,
        blind,
        blindLabel: blind ? blindLabel(panel.subjectId) : null,
        scheduledAt: panel.scheduledAt,
        closedAt: panel.closedAt,
        complete,
        // Closing ends a collection that waits for somebody; with every score in there is nothing to end.
        canClose: mayRun && !complete,
        calledOff,
        canRemind: !calledOff && (mayRun || panel.createdById === session.user.id) && canRemindPanel({ closedAt: panel.closedAt, scheduledAt: panel.scheduledAt, missing: state.filter((s) => !s.submittedAt && s.userId !== session.user.id).length }, new Date()),
        // #1893 — the two correction affordances. Both are re-checked by their
        // own routes; these flags only decide whether a button is offered.
        canEdit: (mayRun || panel.createdById === session.user.id) && !panel.closedAt,
        canReopen: (mayRun || panel.createdById === session.user.id) && !!panel.closedAt,
        // The decision a finished panel produced (#1846), and whether this viewer may record it.
        outcome: panel.outcome,
        outcomeAt: panel.outcomeAt,
        meetingId: panel.meetingId,
        canDecide,
      },
      // The candidate's open applications, for the outcome card — only for
      // someone who may decide, and only what the card needs.
      applications: canDecide
        ? await prisma.application.findMany({
            where: { menteeId: panel.subjectId, status: 'ACTIVE' },
            select: { id: true, stage: true, requisition: { select: { title: true } }, company: { select: { name: true } } },
            orderBy: { updatedAt: 'desc' },
          })
        : [],
      criteria,
      roster,
      // Your own scorecard always comes back — it is yours.
      own: own ? { id: own.id, scores: own.scores, comment: own.comment, submittedAt: own.submittedAt } : null,
      // Everything below is the gated half.
      revealed: reveal,
      scorecards: reveal
        ? submitted.map((s) => ({
            authorId: s.authorId,
            authorName: nameOf.get(s.authorId) ?? null,
            scores: s.scores,
            comment: s.comment,
            submittedAt: s.submittedAt,
          }))
        : [],
      divergence: reveal
        ? divergence(
            criteria.map((c) => c.key),
            submitted.map((s) => ({ authorId: s.authorId, scores: (s.scores ?? {}) as Record<string, unknown> }))
          )
        : [],
      average: reveal ? panelAverage(submitted.map((s) => ({ scores: (s.scores ?? {}) as Record<string, unknown> }))) : null,
    });
  });
}

// Field constraints mirror the create schema on the collection route, so a
// panel cannot be edited into a shape it could not have been created in.
const patchSchema = z.object({
  title: z.string().trim().max(160).optional().nullable(),
  scheduledAt: z.iso.datetime().optional().nullable(),
  addInterviewerIds: z.array(z.string().min(1)).max(10).optional(),
  removeInterviewerIds: z.array(z.string().min(1)).max(10).optional(),
});

// PATCH — fix a panel that was convened wrong (#1893): retitle it, move it, or
// add and drop an interviewer. Only while the panel is OPEN, because changing
// the roster after the reveal would change who "everyone" was; reopen first.
// Dropping someone who already submitted is refused — their scorecard is part
// of the record, and removing them would silently rewrite the panel average.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // Roster/schedule edits are placement writes (#2364) — gated before the
  // panel lookup, like every other capability gate.
  const capGate = await requireCapability(session.user.orgId, 'placements');
  if (capGate) return capGate;
  const isAdmin = await sessionCan(session, 'company.write');

  return await withTenantScope(session, async () => {
    const { id } = await params;
    const parsed = patchSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
    }

    // Inside the caller's tenant only (#3588): the middleware that would
    // narrow this lookup is off in every deployment (and `assertSameOrg()` was a
    // no-op with it until #3588). Another org's panel reads as missing.
    const panel = await prisma.interviewPanel.findFirst({
      where: withinTenant({ id }, await tenantWhere(session)),
      select: {
        id: true,
        orgId: true,
        closedAt: true,
        createdById: true,
        subjectId: true,
        members: { select: { userId: true } },
        scorecards: { select: { authorId: true, submittedAt: true } },
      },
    });
    if (!panel) return NextResponse.json({ error: 'Not found' }, { status: 404 });


    if (!isAdmin && panel.createdById !== session.user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (panel.closedAt) {
      return NextResponse.json({ error: 'This panel is closed', code: 'panel_closed' }, { status: 409 });
    }

    const remove = [...new Set(parsed.data.removeInterviewerIds ?? [])];
    const scored = new Set(panel.scorecards.filter((s) => s.submittedAt).map((s) => s.authorId));
    if (remove.some((userId) => scored.has(userId))) {
      return NextResponse.json({ error: 'That interviewer has already scored', code: 'already_scored' }, { status: 409 });
    }

    // Same validity filter the collection route's POST applies: a ghost member
    // would block completion for ever.
    const add = [...new Set(parsed.data.addInterviewerIds ?? [])].filter(
      (userId) => !panel.members.some((m) => m.userId === userId)
    );
    const addable = add.length
      ? await prisma.user.findMany({
          where: withinTenant<Prisma.UserWhereInput>({ id: { in: add }, ...INTERVIEWER_WHERE }, await tenantWhere(session)),
          select: { id: true },
        })
      : [];
    if (add.length > 0 && addable.length === 0) {
      return NextResponse.json({ error: 'No valid interviewers' }, { status: 400 });
    }
    // Nobody left to score: such a panel could never complete.
    if (remove.length > 0 && addable.length === 0 && panel.members.every((m) => remove.includes(m.userId))) {
      return NextResponse.json({ error: 'A panel needs an interviewer', code: 'last_interviewer' }, { status: 409 });
    }

    const changed: string[] = [];
    if (parsed.data.title !== undefined || parsed.data.scheduledAt !== undefined) {
      await prisma.interviewPanel.update({
        where: { id },
        data: {
          ...(parsed.data.title !== undefined ? { title: parsed.data.title?.trim() || null } : {}),
          ...(parsed.data.scheduledAt !== undefined
            ? { scheduledAt: parsed.data.scheduledAt ? new Date(parsed.data.scheduledAt) : null }
            : {}),
        },
      });
      if (parsed.data.title !== undefined) changed.push('title');
      if (parsed.data.scheduledAt !== undefined) changed.push('scheduledAt');
    }
    if (addable.length > 0) {
      await prisma.interviewPanelMember.createMany({
        data: addable.map((u) => ({ panelId: id, userId: u.id })),
        skipDuplicates: true,
      });
      // A new member now blocks completion until they submit, so they have to
      // be told — exactly as the create route tells the original roster, and
      // with the same blind-safe variant, since a notification naming the
      // candidate would undo the blinding before they open the panel (#819).
      // Without this, a late addition is the "ghost member" the validity filter
      // above exists to prevent.
      const blindEnabled = await resolveSetting('blindReview', { orgId: await settingsOrgOf(session) });
      const subjectName = blindEnabled
        ? null
        : (await prisma.user.findUnique({ where: { id: panel.subjectId }, select: { fullName: true } }))?.fullName ?? '';
      await Promise.all(
        addable.map((u) =>
          blindEnabled
            ? notifyEvent(u.id, 'interview.assignedBlind', { panelId: id })
            : notifyEvent(u.id, 'interview.assigned', { name: subjectName ?? '', panelId: id })
        )
      );
      changed.push(`+${addable.length} interviewers`);
    }
    if (remove.length > 0) {
      const dropped = await prisma.interviewPanelMember.deleteMany({
        where: { panelId: id, userId: { in: remove } },
      });
      // An unsubmitted draft is left where it is rather than deleted: it counts
      // for nothing (only submitted scorecards are ever read, and completion is
      // derived from the roster), and someone removed by mistake and put back
      // finds their draft again.
      if (dropped.count > 0) changed.push(`-${dropped.count} interviewers`);
      // They were told to score it, by mail too: without a word they would still
      // come to the interview, and find a panel that is not theirs any more.
      const gone = panel.members.filter((m) => remove.includes(m.userId) && m.userId !== session.user.id);
      await Promise.all(gone.map((m) => notifyEvent(m.userId, 'interview.unassigned', {})));
    }

    await logActivity({
      action: 'interview_panel.updated',
      actorId: session.user.id,
      actorEmail: session.user.email ?? null,
      targetType: 'interviewPanel',
      targetId: panel.id,
      detail: `subject=${panel.subjectId} changed=${changed.join(',') || 'nothing'}`,
      request,
    });
    return NextResponse.json({ ok: true, changed });
  });
}
