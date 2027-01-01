import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { requireCapability } from '@/lib/capabilityGate';
import { authOptions } from '@/lib/auth';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { INTERVIEWER_WHERE } from '@/lib/interviewerWhere';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { capRows, readListLimit } from '@/lib/listLimit';
import { requireRoleOrPermission, sessionCan } from '@/lib/authz';
import { z } from 'zod';
import { logActivity } from '@/lib/activity';
import { notifyEvent } from '@/lib/notifications/router';
import { resolveTemplateId } from '@/lib/evaluationTemplates';
import { resolveSetting } from '@/lib/settingsResolver';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { isPanelComplete } from '@/lib/interviewPanel';
import { NOT_CALLED_OFF, panelsMissingScores, panelsToDecide } from '@/lib/panelsToDecide';
import { blindLabel, isBlindFor } from '@/lib/blindReview';

// Interview panels (#824). An admin (or a mentor running the round) assigns a
// candidate, a rubric and N interviewers; each scores independently.

const createSchema = z.object({
  subjectId: z.string().min(1),
  interviewerIds: z.array(z.string().min(1)).min(1).max(10),
  title: z.string().trim().max(160).optional().nullable(),
  scheduledAt: z.iso.datetime().optional().nullable(),
});

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // Convening a panel is a placement write (#2364); SCORING one stays under
  // 'evaluations' (#2352, [id]/score) because it writes Evaluation rows. The
  // gate runs before the role check, so a vertical without 'placements' gets
  // the same answer here as on every other handler of the module.
  const capGate = await requireCapability(session.user.orgId, 'placements');
  if (capGate) return capGate;
  const gate = await requireRoleOrPermission(['MENTOR'], 'company.write', { request });
  if ('error' in gate) return gate.error;

  return await withTenantScope(session, async () => {
    const parsed = createSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
    }
    const { subjectId, interviewerIds } = parsed.data;

    // The candidate and every interviewer come from the caller's tenant (#3588):
    // the middleware that would narrow these lookups is off in every deployment.
    const tenant = await tenantWhere(session);
    const subject = await prisma.user.findFirst({ where: withinTenant({ id: subjectId }, tenant), select: { id: true, orgId: true, fullName: true } });
    if (!subject) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });

    // Everyone on the panel has to be a real, active account that can actually
    // sign in and score — a ghost member would block completion for ever.
    const interviewers = await prisma.user.findMany({
      where: withinTenant<Prisma.UserWhereInput>({ id: { in: [...new Set(interviewerIds)] }, ...INTERVIEWER_WHERE }, tenant),
      select: { id: true, fullName: true },
    });
    if (interviewers.length === 0) {
      return NextResponse.json({ error: 'No valid interviewers', code: 'no_valid_interviewers' }, { status: 400 });
    }

    const orgId = subject.orgId ?? resolveOrgId(session);
    const panel = await prisma.interviewPanel.create({
      data: {
        orgId,
        subjectId,
        title: parsed.data.title?.trim() || null,
        scheduledAt: parsed.data.scheduledAt ? new Date(parsed.data.scheduledAt) : null,
        createdById: session.user.id,
        // The rubric is snapshotted at creation so a mid-round change to the
        // org's framework cannot make two interviewers score different things.
        templateId: await resolveTemplateId(orgId, 'MENTEE'),
        members: { create: interviewers.map((i) => ({ userId: i.id })) },
      },
      include: { members: true },
    });

    // Under blind review the assignment notification must not name the
    // candidate either — a push notification that says who it is undoes the
    // blinding before the interviewer even opens the panel (#819).
    const blindEnabled = await resolveSetting('blindReview', { orgId: await settingsOrgOf(session) });
    await Promise.all(
      interviewers.map((i) =>
        blindEnabled
          ? notifyEvent(i.id, 'interview.assignedBlind', { panelId: panel.id })
          : notifyEvent(i.id, 'interview.assigned', { name: subject.fullName, panelId: panel.id })
      )
    );
    await logActivity({
      action: 'interview_panel.created',
      actorId: session.user.id,
      actorEmail: session.user.email ?? null,
      targetType: 'interviewPanel',
      targetId: panel.id,
      detail: `${subject.fullName} · ${interviewers.length} interviewers`,
      request,
    });

    return NextResponse.json({ panel: { id: panel.id } }, { status: 201 });
  });
}

// GET — panels the caller may see: an admin sees the org's, everyone else sees
// the ones they are on. Never includes anyone's scores; that is the detail
// route's job, behind the blind-scoring gate.
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const isAdmin = await sessionCan(session, 'company.read');

  return await withTenantScope(session, async () => {
    const params = new URL(request.url).searchParams;
    const subjectId = params.get('subjectId');
    const status = params.get('status');
    const limit = readListLimit(request, 100);
    const tenant = await tenantWhere(session);
    const me = session.user.id;
    const orgId = resolveOrgId(session);
    // The two things a panel can wait for: the reader's own scorecard, and — for
    // whoever runs the organization's interviews — a decision.
    const toScore: Prisma.InterviewPanelWhereInput = {
      ...NOT_CALLED_OFF,
      closedAt: null,
      members: { some: { userId: me } },
      scorecards: { none: { authorId: me, submittedAt: { not: null } } },
    };
    const undecided = isAdmin && orgId ? new Set((await panelsToDecide(orgId)).map((p) => p.id)) : null;
    const unscored = isAdmin && orgId ? new Set((await panelsMissingScores(orgId)).map((p) => p.id)) : null;
    const mine: Prisma.InterviewPanelWhereInput = {
      ...(subjectId ? { subjectId } : {}),
      ...(isAdmin ? {} : { members: { some: { userId: me } } }),
    };
    const narrowed = status === 'TO_SCORE' ? toScore : status === 'TO_DECIDE' ? { id: { in: [...(undecided ?? [])] } } : status === 'SCORES_MISSING' ? { id: { in: [...(unscored ?? [])] } } : {};
    const toScoreCount = await prisma.interviewPanel.count({ where: withinTenant({ AND: [mine, toScore] }, tenant) });
    const found = await prisma.interviewPanel.findMany({
      // The caller's tenant by hand (#3588): an admin's "the org's panels" was
      // every org's while the middleware is off.
      where: withinTenant({ AND: [mine, narrowed] }, tenant),
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      include: {
        members: true,
        scorecards: { select: { authorId: true, submittedAt: true } },
        interviewRequest: { select: { status: true } },
        meeting: { select: { status: true } },
      },
    });

    const { rows: panels, hasMore } = capRows(found, limit);
    const subjects = await prisma.user.findMany({
      where: { id: { in: panels.map((p) => p.subjectId) } },
      select: { id: true, fullName: true },
    });
    const nameOf = new Map(subjects.map((s) => [s.id, s.fullName]));
    // Blind review (#819) applies to the list too — a name withheld on the
    // detail page but printed in the list next to it is not withheld.
    const blindEnabled = await resolveSetting('blindReview', { orgId: await settingsOrgOf(session) });

    return NextResponse.json({
      hasMore,
      counts: { TO_SCORE: toScoreCount, ...(undecided ? { TO_DECIDE: undecided.size } : {}), ...(unscored ? { SCORES_MISSING: unscored.size } : {}) },
      panels: panels.map((p) => {
        const state = p.members.map((m) => ({
          userId: m.userId,
          submittedAt: p.scorecards.find((s) => s.authorId === m.userId)?.submittedAt ?? null,
        }));
        const own = state.find((s) => s.userId === me);
        const blind = isBlindFor({
          enabled: blindEnabled,
          viewerIsMember: !!own,
          viewerSubmitted: !!own?.submittedAt,
        });
        return {
          id: p.id,
          title: p.title,
          subjectId: blind ? null : p.subjectId,
          subjectName: blind ? null : nameOf.get(p.subjectId) ?? null,
          blind,
          blindLabel: blind ? blindLabel(p.subjectId) : null,
          scheduledAt: p.scheduledAt,
          closedAt: p.closedAt,
          outcome: p.outcome,
          calledOff: p.interviewRequest?.status === 'CANCELLED' || p.meeting?.status === 'CANCELLED',
          toDecide: !!undecided?.has(p.id),
          scoresMissing: !!unscored?.has(p.id),
          createdAt: p.createdAt,
          memberCount: state.length,
          submittedCount: state.filter((s) => s.submittedAt).length,
          complete: isPanelComplete(state, p.closedAt),
          mine: !!own,
          iSubmitted: !!own?.submittedAt,
        };
      }),
    });
  });
}
