import { dateText } from '@/lib/dateInput';
import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { getServerSession, type Session } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { z } from 'zod';
import { canManageProject, isProjectMember, projectInCallerTenant, resolveOwner } from '@/lib/projectAccess';
import { scopeForRole, logScopeDenial, andScope } from '@/lib/authzScope';
import { noticeOwner } from '@/lib/handoverNotices';
import { logActivity } from '@/lib/activity';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { requireCapability } from '@/lib/capabilityGate';
import { createOrGetProjectConversation } from '@/lib/conversations';
import { mergeTeam, internCount } from '@/lib/projectTeam';
import { enforceRateLimit } from '@/lib/rateLimit';
import { checkProjectLimit, projectLimitError } from '@/lib/planGate';
import { notifyAdminsHeldByPlan } from '@/lib/planGateNotify';
import { resolveOrgId } from '@/lib/orgScope';
import { httpUrl } from '@/lib/httpUrl';
import { TEXT_LIMITS } from '@/lib/textLimits';

const include = {
  ownerUser: { select: { id: true, fullName: true, role: true } },
  ownerCompany: { select: { id: true, name: true } },
  tasks: {
    orderBy: { order: 'asc' },
    include: { assignee: { select: { id: true, fullName: true } } },
  },
  // Legacy membership source for the card's "who's on it" row (#616). No `take`
  // here any more: the row is merged with `members` into the team (#51), and a
  // truncated list would silently under-count the interns.
  relations: {
    where: { status: 'ACTIVE' },
    select: {
      mentee: { select: { id: true, fullName: true } },
      mentor: { select: { id: true, fullName: true } },
    },
  },
  members: {
    orderBy: { addedAt: 'asc' },
    select: { role: true, functionalRole: true, addedAt: true, user: { select: { id: true, fullName: true, role: true } } },
  },
  // Filtered relation count: the card shows an owner there is something waiting
  // without loading every request (#51).
  _count: { select: { relations: true, joinRequests: { where: { status: 'PENDING' } } } },
} as const;

// GET — projects visible to the caller (admin: all; mentor: owned; company: their company's).
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  return withTenantScope(session, async () => {
  // Fail-closed scoping (#849): SOURCE used to fall past the role chain here
  // and read every project, private ones included. Per-role scopes now live in
  // authzScope.ts and an unlisted role is denied instead of unfiltered.
  const scope = await scopeForRole(session.user, 'project');
  if (!scope) {
    await logScopeDenial(session.user, 'GET /api/projects');
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  // This list takes no query filters today, so `andScope` is a pass-through
  // here — it is used anyway (#2288) so that "the scope is a conjunct" is a
  // property of the module that owns scoping and not a habit each route has to
  // remember. The MENTOR and MENTEE project scopes are `OR`s, so the first
  // hand-rolled `where.OR = […]` filter added here would replace the scope in
  // exactly the way it did on /api/mentorship; adding it as another argument
  // to this call cannot.
  // The caller's tenant is its own conjunct (#2622): the ADMIN scope is `{}`
  // and the org middleware scopes nothing with MT_ENFORCE_ISOLATION off, so an
  // admin listed every tenant's projects and a mentee every tenant's public
  // ones. The cross-tenant public showcase is /projects, not this list.
  const where = andScope<Prisma.ProjectWhereInput>(scope, await tenantWhere(session));

  const projects = await prisma.project.findMany({ where, include, orderBy: { updatedAt: 'desc' } });
  // The card's "who's on it" row and its intern count come from the merged team
  // (members + legacy relations), never from `_count.relations` alone (#51).
  const withTeam = projects.map((p) => {
    const team = mergeTeam(p.members, p.relations);
    return { ...p, team, internCount: internCount(team) };
  });
  // Showcase-only roles (mentee, source) browse the public set — keep it
  // PII-free (names stripped, count only) for projects they are NOT on. A mentee
  // who is a member of the project is a colleague of everyone in it, so they see
  // the roster (they are in the same group chat anyway).
  if (session.user.role === 'MENTEE' || session.user.role === 'SOURCE') {
    return NextResponse.json({
      projects: withTeam.map(({ relations: _relations, members: _members, team, ...rest }) =>
        team.some((m) => m.id === session.user.id) ? { ...rest, team } : rest
      ),
    });
  }
  return NextResponse.json({ projects: withTeam });
  });
}

const schema = z.object({
  name: z.string().trim().min(1).max(TEXT_LIMITS.projectName),
  description: z.string().max(TEXT_LIMITS.projectDescription).optional().nullable(),
  technologies: z.array(z.string()).max(50).optional(),
  repoUrl: httpUrl().max(TEXT_LIMITS.projectUrl).optional().or(z.literal('')),
  demoUrl: httpUrl().max(TEXT_LIMITS.projectUrl).optional().or(z.literal('')),
  boardUrl: httpUrl().max(TEXT_LIMITS.projectUrl).optional().or(z.literal('')),
  status: z.enum(['DRAFT', 'ACTIVE', 'COMPLETED', 'ARCHIVED', 'CANCELLED']).optional(),
  isPublic: z.boolean().optional(),
  goals: z.string().max(TEXT_LIMITS.projectGoals).optional().nullable(),
  startDate: dateText.optional().nullable(),
  endDate: dateText.optional().nullable(),
  // Which contributor terms this project's members accept (#1026).
  contributorTermsKey: z.string().max(60).optional().nullable().or(z.literal('')),
  contributorTermsRequired: z.boolean().optional(),
  ownerType: z.enum(['ADMIN', 'MENTOR', 'MENTEE', 'COMPANY']).optional(),
  ownerUserId: z.string().optional().nullable(),
  ownerCompanyId: z.string().optional().nullable(),
  // The project this one is a second round of: its own goal templates come along.
  copyFrom: z.string().max(40).optional(),
});

// Who may create a project (#2270). ADMIN may set any owner; a MENTOR or a
// MENTEE always owns what they create. COMPANY and SOURCE are deliberately
// absent: `canManageProject()` refuses `ownerType: 'COMPANY'` by design
// (companies are read-only) and a `ProjectMember` row cannot hold a company, so
// a company-created project would be unmanageable by its own creator; a SOURCE
// has no project workflow and no `ProjectOwnerType` member of its own.
const CAN_CREATE = new Set(['ADMIN', 'MENTOR', 'MENTEE']);

/** The goals written for one project, to go into its copy; null when the caller has no say in that project. */
async function ownTemplates(session: Session, id: string) {
  if (!(await projectInCallerTenant(session, id))) return null;
  const source = await prisma.project.findFirst({
    where: withinTenant({ id }, await tenantWhere(session)),
    select: {
      ownerType: true, ownerUserId: true, ownerCompanyId: true,
      taskTemplates: { where: { archivedAt: null }, orderBy: { createdAt: 'asc' }, select: { title: true, translations: true, machineTranslated: true } },
    },
  });
  if (!source || !(canManageProject(session.user, source) || (await isProjectMember(session.user, id)))) return null;
  return source.taskTemplates.map((row) => ({
    title: row.title,
    ...(row.translations !== null && { translations: row.translations as Prisma.InputJsonValue }),
    ...(row.machineTranslated !== null && { machineTranslated: row.machineTranslated as Prisma.InputJsonValue }),
  }));
}

// POST — create a project. Admin may set any owner; a mentor or mentee owns it.
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // Intern projects are not a MARKETING capability (#2499): refuse the write
  // even when the nav entry is hidden, so a hand-typed URL cannot create one.
  const capGate = await requireCapability(session.user.orgId, 'projects');
  if (capGate) return capGate;
  // A signed-in caller with the wrong role is forbidden, not unauthenticated —
  // this used to answer 401 and send the client off to re-sign-in.
  if (!CAN_CREATE.has(session.user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  // The cheap brake on a write surface that is now open to the largest role
  // population (#2270). Keyed on the user id, not the IP: mentees are students
  // who share a campus/dorm NAT, and an IP-keyed bucket would let one person's
  // burst lock out a whole cohort. Not a quota — the default counter store is
  // per-process and resets on redeploy (see lib/rateLimit.ts).
  const limited = enforceRateLimit(request, 'project-create', {
    limit: 10,
    windowMs: 60 * 60 * 1000,
    subject: session.user.id,
  });
  if (limited) return limited;
  return withTenantScope(session, async () => {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
  const d = parsed.data;

  // The plan's project cap (#2273) — the quota the rate limit above is not.
  // Checked against the SESSION's org because that is the tenant the row will
  // land in: Project is a registered tenant model, so the create below is
  // stamped by the middleware bound in withTenantScope, not by anything this
  // handler passes. Gating on the owner's org instead would be a different
  // number from the one the row gets.
  //
  // Fails open when no org resolves, exactly like the relation gate — a tenant
  // that predates the org backfill must not lose the ability to create.
  const projectGate = await checkProjectLimit(resolveOrgId(session));
  if (!projectGate.allowed) {
    // FREE CORE (#3270): a mentee is a participant, never a buyer — the answer
    // is capacity-shaped (no plan, no quota, no upgrade) and the org's admins
    // are told why. Staff keep the operator body the upgrade prompt reads.
    if (session.user.role === 'MENTEE') {
      await notifyAdminsHeldByPlan(resolveOrgId(session), 'plan_limit.project_held', projectGate.limit);
      return NextResponse.json({ error: 'No new projects can be created right now', code: 'project_capacity' }, { status: 409 });
    }
    return NextResponse.json(projectLimitError(projectGate), { status: 403 });
  }
  // A mentee creates only for themselves, and the two programme-level flags
  // below (`isPublic`, `contributorTerms*`) are not theirs to set.
  const menteeCreator = session.user.role === 'MENTEE';

  // Resolve & authorize ownership (no orphan projects).
  let owner;
  if (session.user.role === 'MENTOR' || session.user.role === 'MENTEE') {
    // Self-owned, always: a client-supplied ownerType/ownerUserId/ownerCompanyId
    // is ignored, so neither role can create a project owned by someone else.
    owner = {
      ownerType: session.user.role as 'MENTOR' | 'MENTEE',
      ownerUserId: session.user.id,
      ownerCompanyId: null,
    };
  } else {
    // ADMIN ownership defaults to the acting admin when no user id is supplied.
    const ownerUserId = d.ownerType === 'ADMIN' ? d.ownerUserId || session.user.id : d.ownerUserId;
    owner = await resolveOwner(session, { ownerType: d.ownerType, ownerUserId, ownerCompanyId: d.ownerCompanyId });
    if (!owner) return NextResponse.json({ error: 'A valid owner (admin, mentor, mentee or company) is required' }, { status: 400 });
  }

  const templates = d.copyFrom ? await ownTemplates(session, d.copyFrom) : [];
  if (!templates) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const project = await prisma.project.create({
    data: {
      // Stamped by hand (#2622, as #2542 did for companies): with the flag off
      // the middleware fills nothing in, and a NULL-org project is the default
      // org's — invisible to the admin of any other tenant who just created it,
      // now that the list and every by-id route are tenant-scoped.
      orgId: resolveOrgId(session),
      // Person owners also get an OWNER member row (#617) so the members
      // table is authoritative from day one.
      ...(owner.ownerUserId ? { members: { create: { userId: owner.ownerUserId, role: 'OWNER' } } } : {}),
      name: d.name,
      description: d.description || null,
      technologies: d.technologies ?? [],
      repoUrl: d.repoUrl || null,
      demoUrl: d.demoUrl || null,
      boardUrl: d.boardUrl || null,
      status: d.status ?? 'ACTIVE',
      // A mentee's own project starts private, whatever the request says
      // (#2270): `isPublic` puts a project on the fully anonymous /projects
      // showcase and into sitemap.xml, next to the owner's real full name. A
      // mentee publishing their own work is a policy decision for the programme,
      // not a side effect of opening self-service creation.
      isPublic: menteeCreator ? false : d.isPublic ?? false,
      goals: d.goals || null,
      startDate: d.startDate ? new Date(d.startDate) : null,
      endDate: d.endDate ? new Date(d.endDate) : null,
      // The project-level IP gate is the programme's call, not the
      // contributor's (#2270) — same reasoning as `isPublic`, and now enforced
      // the same way. The portal form hides the picker, but that was the only
      // thing stopping a mentee from posting `contributorTermsRequired: false`
      // (or a `contributorTermsKey` with no document behind it, which disables
      // the gate through the documented "key with no text" fallback): nobody
      // joining the project would ever be asked to accept terms, and the
      // project would drop out of the admin acceptance report, which only
      // counts `contributorTermsRequired: true` rows. A mentee-created project
      // therefore keeps the platform default until an admin says otherwise.
      contributorTermsKey: menteeCreator ? null : d.contributorTermsKey || null,
      ...(!menteeCreator && d.contributorTermsRequired !== undefined
        ? { contributorTermsRequired: d.contributorTermsRequired }
        : {}),
      ...owner,
      ...(templates.length > 0 && { taskTemplates: { create: templates.map((row) => ({ ...row, orgId: resolveOrgId(session), createdById: session.user.id })) } }),
    },
    include,
  });
  await createOrGetProjectConversation(project.id);
  await noticeOwner(owner.ownerUserId, session.user.id, { kind: 'project', id: project.id, name: project.name });
  await logActivity({ action: 'project.create', actorId: session.user.id, actorEmail: session.user.email ?? null, targetType: 'project', targetId: project.id });
  return NextResponse.json({ project }, { status: 201 });
  });
}
