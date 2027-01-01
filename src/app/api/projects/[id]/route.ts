import { dateText } from '@/lib/dateInput';
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { syncProjectSeriesInBackground, syncSeriesBounded } from '@/lib/googleCalendarSeriesSync';
import { sessionCan } from '@/lib/authz';
import { z } from 'zod';
import { canViewProject, resolveOwner, isProjectOwner, isProjectMember, projectInCallerTenant } from '@/lib/projectAccess';
import { logActivity } from '@/lib/activity';
import { noticeOwner } from '@/lib/handoverNotices';
import { withTenantScope } from '@/lib/orgContext';
import { requireCapability } from '@/lib/capabilityGate';
import { createOrGetProjectConversation } from '@/lib/conversations';
import { mergeTeam, internCount } from '@/lib/projectTeam';
import { httpUrl } from '@/lib/httpUrl';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { isRunningProject } from '@/lib/runningProject';

const include = {
  ownerUser: { select: { id: true, fullName: true, role: true } },
  ownerCompany: { select: { id: true, name: true } },
  relations: {
    // `timezone` (#1210): the weekly-meeting card shows the next call on every
    // team member's clock, so the zones have to travel with the team.
    select: {
      id: true,
      pipelineStatus: true,
      mentee: { select: { id: true, fullName: true, timezone: true } },
      mentor: { select: { id: true, fullName: true, timezone: true } },
    },
  },
  tasks: {
    // Archived to-dos stay in the DB as a record but leave the project's list.
    where: { archivedAt: null },
    orderBy: { order: 'asc' },
    include: {
      assignee: { select: { id: true, fullName: true, isActive: true } },
      // A to-do from the shared pool reads its wording from the template, in the
      // viewer's language (#1113) — so the client needs it alongside the snapshot.
      template: { select: { id: true, title: true, translations: true, archivedAt: true } },
    },
  },
  members: {
    orderBy: { addedAt: 'asc' },
    select: { role: true, functionalRole: true, addedAt: true, user: { select: { id: true, fullName: true, role: true, timezone: true } } },
  },
} as const;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return await withTenantScope(session, async () => {
    const { id } = await params;
    // Another tenant's project answers like a missing one (#2622).
    if (!(await projectInCallerTenant(session, id))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const project = await prisma.project.findUnique({ where: { id }, include });
    if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const team = mergeTeam(project.members, project.relations);
    // Being on the project is itself a right to read it (#51): a mentee added to
    // a private project could not open it, because visibility only ever looked at
    // ownership and the public flag.
    const onTheTeam = team.some((m) => m.id === session.user.id);
    if (!canViewProject(session.user, project) && !onTheTeam) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    return NextResponse.json({ project: { ...project, team, internCount: internCount(team) } });
  });
}

const schema = z.object({
  name: z.string().trim().min(1).max(TEXT_LIMITS.projectName).optional(),
  description: z.string().max(TEXT_LIMITS.projectDescription).nullable().optional(),
  technologies: z.array(z.string()).max(50).optional(),
  repoUrl: httpUrl().max(TEXT_LIMITS.projectUrl).optional().or(z.literal('')),
  demoUrl: httpUrl().max(TEXT_LIMITS.projectUrl).optional().or(z.literal('')),
  boardUrl: httpUrl().max(TEXT_LIMITS.projectUrl).optional().or(z.literal('')),
  status: z.enum(['DRAFT', 'ACTIVE', 'COMPLETED', 'ARCHIVED', 'CANCELLED']).optional(),
  isPublic: z.boolean().optional(),
  goals: z.string().max(TEXT_LIMITS.projectGoals).nullable().optional(),
  startDate: dateText.nullable().optional(),
  endDate: dateText.nullable().optional(),
  // Which contributor terms this project's members accept (#1026). Empty
  // string = the platform default; owner-only, like the other policy fields.
  contributorTermsKey: z.string().max(60).nullable().optional().or(z.literal('')),
  contributorTermsRequired: z.boolean().optional(),
  // Owner change (transfer) — admin only.
  ownerType: z.enum(['ADMIN', 'MENTOR', 'MENTEE', 'COMPANY']).optional(),
  ownerUserId: z.string().nullable().optional(),
  ownerCompanyId: z.string().nullable().optional(),
});

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const capGate = await requireCapability(session.user.orgId, 'projects');
  if (capGate) return capGate;
  return await withTenantScope(session, async () => {
    const { id } = await params;
    // Another tenant's project answers like a missing one (#2622).
    if (!(await projectInCallerTenant(session, id))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const project = await prisma.project.findUnique({ where: { id } });
    if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    // Owner-only fields (#619): owners (admin / OWNER member / legacy owner)
    // edit everything; other MENTOR members only the collaborative fields.
    const owner = await isProjectOwner(session.user, id);
    const member = owner || (session.user.role === 'MENTOR' && (await isProjectMember(session.user, id)));
    if (!member) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
    const d = parsed.data;

    if (!owner) {
      const protectedSent = (['name', 'status', 'isPublic', 'startDate', 'endDate', 'ownerType', 'ownerUserId', 'ownerCompanyId', 'contributorTermsKey', 'contributorTermsRequired'] as const)
        .filter((k) => d[k] !== undefined);
      if (protectedSent.length > 0) {
        return NextResponse.json(
          { error: 'Only a project owner may change these fields', fields: protectedSent, code: 'owner_only' },
          { status: 403 }
        );
      }
    }

    // The two programme-level flags stay with an admin, whoever owns the
    // project (#2270). POST refuses them from a mentee at creation; without the
    // same rule here a mentee owner could create a private, gated project and
    // then simply PUT `isPublic: true` / `contributorTermsRequired: false`
    // back. The portal form sends neither field, so this cannot fire from the
    // UI — it closes the API path.
    if (session.user.role === 'MENTEE') {
      const programmeSent = (['isPublic', 'contributorTermsKey', 'contributorTermsRequired'] as const)
        .filter((k) => d[k] !== undefined);
      if (programmeSent.length > 0) {
        return NextResponse.json(
          {
            error: 'An admin decides whether a project is published and which contributor terms it uses',
            fields: programmeSent,
            code: 'programme_only',
          },
          { status: 403 }
        );
      }
    }

    const data: Record<string, unknown> = {};
    if (d.name !== undefined) data.name = d.name;
    if (d.description !== undefined) data.description = d.description || null;
    if (d.technologies !== undefined) data.technologies = d.technologies;
    if (d.repoUrl !== undefined) data.repoUrl = d.repoUrl || null;
    if (d.demoUrl !== undefined) data.demoUrl = d.demoUrl || null;
    if (d.boardUrl !== undefined) data.boardUrl = d.boardUrl || null;
    if (d.status !== undefined) data.status = d.status;
    if (d.isPublic !== undefined) data.isPublic = d.isPublic;
    if (d.goals !== undefined) data.goals = d.goals || null;
    if (d.startDate !== undefined) data.startDate = d.startDate ? new Date(d.startDate) : null;
    if (d.endDate !== undefined) data.endDate = d.endDate ? new Date(d.endDate) : null;
    if (d.contributorTermsKey !== undefined) data.contributorTermsKey = d.contributorTermsKey || null;
    if (d.contributorTermsRequired !== undefined) data.contributorTermsRequired = d.contributorTermsRequired;

    // Transfer (admin only): change the owner, preserving the invariant.
    let transferred: string | null = null;
    // Admin reach from the permission rule, not the role string (#1571).
    const isAdmin = !!d.ownerType && (await sessionCan(session, 'program.write', undefined, { reached: true }));
    if (d.ownerType && isAdmin) {
      // For ADMIN ownership default to the acting admin when no specific user is
      // given (the UI has no admin picker), so a transfer to "Admin (me)" works
      // even if the client didn't send an id.
      const ownerUserId = d.ownerType === 'ADMIN' ? d.ownerUserId || session.user.id : d.ownerUserId;
      const owner = await resolveOwner(session, { ownerType: d.ownerType, ownerUserId, ownerCompanyId: d.ownerCompanyId });
      if (!owner) return NextResponse.json({ error: 'Invalid owner' }, { status: 400 });
      Object.assign(data, owner);
      transferred = `${project.ownerType} → ${owner.ownerType}`;
    }

    const newOwnerId = transferred && typeof data.ownerUserId === 'string' ? data.ownerUserId : null;
    // Keep the members table in step with a legacy transfer (#617): the new
    // person owner becomes (or stays) an OWNER member. Previous owners keep
    // their rows — multi-owner is allowed; removal goes through /members.
    const updated = await prisma.$transaction(async (tx) => {
      if (newOwnerId) {
        await tx.projectMember.upsert({
          where: { projectId_userId: { projectId: id, userId: newOwnerId } },
          update: { role: 'OWNER' },
          create: { projectId: id, userId: newOwnerId, role: 'OWNER' },
        });
      }
      return tx.project.update({ where: { id }, data, include });
    });
    if (newOwnerId) {
      await createOrGetProjectConversation(id);
      syncProjectSeriesInBackground(id);
      if (newOwnerId !== project.ownerUserId) await noticeOwner(newOwnerId, session.user.id, { kind: 'project', id, name: updated.name });
    }
    // Closing the project takes its recurring meeting out of the team's calendars,
    // opening it again puts it back.
    if (isRunningProject(updated.status) !== isRunningProject(project.status)) syncProjectSeriesInBackground(id);
    if (transferred) {
      await logActivity({ action: 'project.transfer', level: 'warning', actorId: session.user.id, actorEmail: session.user.email ?? null, targetType: 'project', targetId: id, detail: transferred });
    }
    return NextResponse.json({ project: updated });
  });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const capGate = await requireCapability(session.user.orgId, 'projects');
  if (capGate) return capGate;
  return await withTenantScope(session, async () => {
    const { id } = await params;
    // Another tenant's project answers like a missing one (#2622).
    if (!(await projectInCallerTenant(session, id))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const project = await prisma.project.findUnique({ where: { id } });
    if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    // Deletion is owner-only (#619).
    if (!(await isProjectOwner(session.user, id))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    // The rows of its recurring meetings outlive the project (SetNull), so they
    // are switched off with it, or they would stay in the members' calendars.
    const series = await prisma.meetingSeries.findMany({ where: { projectId: id, active: true } });
    // Detach mentees, then delete.
    await prisma.$transaction([
      prisma.mentorshipRelation.updateMany({ where: { projectId: id }, data: { projectId: null } }),
      prisma.meetingSeries.updateMany({ where: { projectId: id }, data: { active: false } }),
      prisma.project.delete({ where: { id } }),
    ]);
    await Promise.all(series.map((s) => syncSeriesBounded({ ...s, projectId: null, active: false })));
    await logActivity({ action: 'project.delete', level: 'warning', actorId: session.user.id, actorEmail: session.user.email ?? null, targetType: 'project', targetId: id });
    return NextResponse.json({ ok: true });
  });
}
