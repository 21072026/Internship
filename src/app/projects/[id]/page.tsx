import { RecordTitle } from '@/components/RecordTitle';
import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import { PublicLink as Link } from '@/components/landing/PublicLink';
import { notFound } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { GraduationCap, Github, ExternalLink, Trello, ArrowLeft } from 'lucide-react';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { inCallerTenant } from '@/lib/tenantFilter';
import { getServerDictionary } from '@/i18n/server';
import { Badge } from '@/components/ui/Badge';
import { mergeTeam, internCount, type TeamMember } from '@/lib/projectTeam';
import { ProjectQuickActions } from '@/components/project/ProjectQuickActions';
import { ProjectWeeklyMeeting } from '@/components/project/ProjectWeeklyMeeting';
import { ProjectGoals } from '@/components/project/ProjectGoals';
import { ProjectJoinRequests } from '@/components/project/ProjectJoinRequests';
import { ProjectMembersPanel } from '@/components/project/ProjectMembersPanel';
import { BrandWordmark } from '@/components/BrandWordmark';
import { PersonHoverCard } from '@/components/PersonHoverCard';
import { PublicShell } from '@/components/landing/PublicShell';
import { JoinHint } from '@/components/landing/JoinHint';
import { publicOrgWhere } from '@/lib/publicScope';
import { snippet } from '@/lib/snippet';
import { roleHome } from '@/lib/roleHome';
import { projectTermsState } from '@/lib/contributorTerms';
import { templateToHtml } from '@/lib/renderTemplate';
import { ContributorTermsAccept } from '@/components/ContributorTermsAccept';
import { outsideProgram } from '@/lib/programReach';
import { isRunningProject } from '@/lib/runningProject';

export const dynamic = 'force-dynamic';

const STATUS_VARIANT: Record<string, 'success' | 'info' | 'default' | 'warning'> = {
  DRAFT: 'warning', ACTIVE: 'success', COMPLETED: 'info', ARCHIVED: 'default', CANCELLED: 'default',
};

// Project detail (#616). Public visitors get the PII-free showcase view of
// public projects, exactly as before. Signed-in internal viewers — admins,
// the owning mentor, the owning company — also see status, dates, goals,
// members and task progress.
//
// The people actually working on the project (#51) belong in that second group:
// a mentee member used to get the visitor's view of their own project — a name,
// three links and "2 interns" — even though they sit in the project's group chat
// with everyone on it. They now see the roster, the recurring meeting, their own
// goals, and shortcuts to the owner and the group chat.
// The project's own name (#1376) — but only a PUBLIC project's: a private one
// must never leak even its name (the rule /p/[userId]'s showcase follows), and
// metadata is resolved for whoever requests the URL, before the page decides
// they may not see it. Everything else gets the showcase's title.
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const project = await prisma.project.findFirst({ where: { id, isPublic: true, ...(await publicOrgWhere()) }, select: { name: true, description: true } });
  return pageMetadata((t) =>
    project
      ? { title: project.name, description: snippet(project.description) ?? t.seo.projectDescription.replace('{name}', project.name) }
      : { title: t.projects.showcaseTitle },
    // Its own card; for a private or unknown id that route answers with the
    // generic brand card (#1378), so the URL itself reveals nothing.
    `/projects/${encodeURIComponent(id)}/opengraph-image`
  );
}

export default async function ProjectDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { locale, t } = await getServerDictionary();
  const session = await getServerSession(authOptions);

  // Scoped to the caller's org (#2356): a by-id fetch with no org filter is a
  // cross-tenant IDOR under MT_ENFORCE_ISOLATION — a signed-in admin of org A
  // could open org B's private project (name, goals, roster, join requests) by
  // id. Binding the session's org here makes a cross-org id resolve to null →
  // notFound(). Anonymous visitors bind no org, so the public showcase view of
  // public projects is unchanged; a no-op entirely while the flag is off.
  const p = await withTenantScope(session, () => prisma.project.findUnique({
    where: { id },
    select: {
      name: true, description: true, technologies: true, repoUrl: true, demoUrl: true, boardUrl: true, status: true,
      isPublic: true, goals: true, startDate: true, endDate: true,
      contributorTermsKey: true, contributorTermsRequired: true,
      ownerType: true, ownerUserId: true, ownerCompanyId: true, orgId: true,
      ownerUser: { select: { id: true, fullName: true } }, ownerCompany: { select: { name: true } },
      // `timezone` (#1210): the weekly-meeting form previews the slot on every
      // member's clock, so the zones travel with the team.
      members: {
        orderBy: { addedAt: 'asc' },
        select: { role: true, functionalRole: true, addedAt: true, user: { select: { id: true, fullName: true, timezone: true } } },
      },
      relations: {
        where: { status: 'ACTIVE' },
        select: {
          mentee: { select: { id: true, fullName: true, timezone: true } },
          mentor: { select: { id: true, fullName: true, timezone: true } },
        },
      },
    },
  }));
  if (!p) notFound();

  // …and that binding is a no-op with the flag off, which is every deployment
  // today (#2622): another tenant's ADMIN got the full internal view below —
  // roster, join requests, goals, the members panel — of any project, private
  // ones included. A signed-in visitor from another tenant is therefore read
  // exactly like an anonymous one: the public stub of a public project (the
  // showcase is cross-tenant by design), a 404 for anything else. `viewer` is
  // the session only when it may act here; the header's way home still follows
  // the real session.
  // A PROGRAM_ADMIN is such a visitor for a project of another programme (#1577).
  const viewer =
    session && (await inCallerTenant(p.orgId, session.user.orgId)) && !(await outsideProgram(session.user, { projectId: id })) ? session : null;
  // On a tenant's own domain the showcase is the tenant's, like the list it comes from.
  const shown = viewer ? {} : await publicOrgWhere();
  if (shown.orgId && shown.orgId !== p.orgId) notFound();
  const role = viewer?.user.role;
  const team = mergeTeam(p.members, p.relations);
  const interns = internCount(team);
  const isMember = !!viewer && team.some((m) => m.id === viewer.user.id);
  const isLead =
    role === 'ADMIN' ||
    (!!viewer && p.ownerUserId === viewer.user.id) ||
    (!!viewer && p.members.some((m) => m.user.id === viewer.user.id && m.role === 'OWNER'));
  // Who may summon the whole team into a room (#1055). Mirrors the server rule
  // in resolveMeetingContext: admins and OWNER/MENTOR members — mentee members
  // join a call, they don't call everyone in.
  const canStartMeeting =
    isLead ||
    (!!viewer && p.members.some((m) => m.user.id === viewer.user.id && m.role === 'MENTOR'));
  const canInternal =
    isLead ||
    isMember ||
    (role === 'COMPANY' && !!viewer?.user.companyId && p.ownerCompanyId === viewer.user.companyId);
  if (!p.isPublic && !canInternal) notFound();

  // Project-level contributor terms (#1026). This is the gate the design doc
  // calls the middle link of the chain: platform acceptance says "these are the
  // rules here", project acceptance says "…and I accept them for THIS work",
  // which is the part § 40 UrhG actually cares about.
  //
  // It stands in front of the *internal* view only — the roster, the goals, the
  // task list. A public visitor still gets the showcase stub, and an admin is
  // never gated: they are looking in to administer, not to contribute, and
  // locking an admin out of a project they must supervise would be a bug, not a
  // safeguard.
  const gate = isMember && role !== 'ADMIN'
    ? await projectTermsState(viewer!.user.id, { id, ...p }, locale)
    : { terms: null, accepted: true };

  if (gate.terms && !gate.accepted) {
    const c = t.contributorTerms;
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-50">
        <header className="border-b border-gray-200 bg-white/80 backdrop-blur-sm">
          <div className="mx-auto flex h-16 max-w-2xl items-center gap-2 px-3 sm:px-4">
            <Link href={roleHome(role)} className="flex min-w-0 items-center gap-2">
              <BrandWordmark oneLine />
            </Link>
          </div>
        </header>
        <main id="main-content" className="mx-auto max-w-2xl px-3 py-6 sm:px-4 sm:py-12">
          <Link
            href={role === 'MENTOR' ? '/mentor/projects' : '/portal/projects'}
            className="mb-6 inline-flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700"
          >
            <ArrowLeft className="h-4 w-4" /> {t.projects.allProjects}
          </Link>
          <div
            data-testid="project-terms-gate"
            className="rounded-2xl border border-gray-200 bg-white p-5 sm:p-8"
          >
            <RecordTitle name={p.name} />
            <h1 className="min-w-0 text-xl font-bold text-gray-900">{p.name}</h1>
            <p className="mt-1 text-sm text-gray-500">{c.projectGateBody}</p>
            <p className="mt-3 text-xs text-gray-400">
              {c.versionLabel}: {gate.terms.version}
              {gate.terms.key !== 'default' && <> · {gate.terms.key}</>}
            </p>
            {gate.terms.authoritativeLocale && (
              <p
                data-testid="terms-translation-notice"
                className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
              >
                {c.translationNotice.replace('{locale}', gate.terms.authoritativeLocale.toUpperCase())}
              </p>
            )}
            <article
              data-testid="terms-body"
              tabIndex={0}
              aria-label={c.stepTitle}
              className="prose prose-sm mt-4 max-h-[26rem] max-w-none overflow-y-auto rounded-lg border border-gray-100 p-4 text-gray-700 [&_h1]:text-lg [&_h1]:font-bold [&_h2]:mt-4 [&_h2]:text-base [&_h2]:font-semibold [&_li]:my-1 [&_ul]:list-disc [&_ul]:pl-5"
              dangerouslySetInnerHTML={{ __html: templateToHtml(gate.terms.body) }}
            />
            <ContributorTermsAccept
              version={gate.terms.version}
              termsKey={gate.terms.key}
              projectId={id}
              labels={{
                intro: c.acceptIntro,
                checkbox: c.acceptCheckbox,
                button: c.acceptButton,
                versionChanged: c.versionChanged,
              }}
            />
          </div>
        </main>
      </div>
    );
  }

  // A public project accepts join requests from anyone signed in who is not on
  // it yet (mentees and mentors alike), while it is running.
  const canRequestToJoin = !!viewer && !isMember && p.isPublic && isRunningProject(p.status) && (role === 'MENTEE' || role === 'MENTOR');
  const existingRequest = canRequestToJoin
    ? await prisma.projectJoinRequest.findUnique({
        where: { projectId_userId: { projectId: id, userId: viewer!.user.id } },
        select: { status: true },
      })
    : null;

  const tech = Array.isArray(p.technologies) ? (p.technologies as string[]) : [];
  const owner = p.ownerType === 'COMPANY' ? p.ownerCompany?.name : p.ownerUser?.fullName;
  const statusLabel = t.projects[p.status.toLowerCase() as 'draft' | 'active' | 'completed' | 'archived' | 'cancelled'];
  const fmt = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '…');

  const roleLabel = (m: TeamMember) =>
    m.role === 'MENTEE'
      ? m.functionalRole
        ? (t.projects.functionalRoles as Record<string, string>)[m.functionalRole]
        : t.projects.roleMentee
      : m.role === 'OWNER'
        ? t.projects.roleOwner
        : t.projects.roleMentorMember;

  const body = (
      <div className="max-w-2xl mx-auto">
        {/* Back link: internal viewers return to their own project list (where
            they came from); public visitors get the showcase header link. A
            mentee member used to be sent to /projects — the public showcase,
            which does not contain their own private project (#1114). */}
        <Link
          href={
            role === 'ADMIN' ? '/admin/projects'
              : role === 'MENTOR' ? '/mentor/projects'
              : role === 'MENTEE' && isMember ? '/portal/projects'
              : '/projects'
          }
          className="inline-flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700 mb-6"
        >
          {isLead || (role === 'MENTEE' && isMember)
            ? <><ArrowLeft className="h-4 w-4" /> {t.projects.allProjects}</>
            : <><GraduationCap className="h-4 w-4 text-blue-600" /> {t.projects.showcaseTitle}</>}
        </Link>
        <div className="rounded-2xl border border-gray-200 bg-white p-5 sm:p-8">
          <div className="flex items-center gap-2 flex-wrap">
            <RecordTitle name={p.name} />
            <h1 className="min-w-0 text-2xl font-bold text-gray-900">{p.name}</h1>
            {canInternal && <Badge variant={STATUS_VARIANT[p.status]}>{statusLabel}</Badge>}
            {p.isPublic && canInternal && <Badge variant="purple">{t.projects.public}</Badge>}
          </div>
          {owner && <p className="text-sm text-gray-500 mt-1">{t.projects.by} {owner}</p>}
          {p.description && <p className="text-gray-700 mt-4 whitespace-pre-wrap">{p.description}</p>}
          {tech.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-5">
              {tech.map((x) => <span key={x} className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 text-sm">{x}</span>)}
            </div>
          )}
          <div className="mt-6 flex flex-wrap gap-x-4 gap-y-2 text-sm">
            {p.repoUrl && <a href={p.repoUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-blue-600 hover:underline"><Github className="h-4 w-4" />{t.projects.repo}</a>}
            {p.demoUrl && <a href={p.demoUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-blue-600 hover:underline"><ExternalLink className="h-4 w-4" />{t.projects.demo}</a>}
            {p.boardUrl && <a href={p.boardUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-blue-600 hover:underline"><Trello className="h-4 w-4" />{t.projects.board}</a>}
          </div>

          {viewer && (isMember || canRequestToJoin) && (
            <ProjectQuickActions
              projectId={id}
              ownerUserId={p.ownerUser?.id ?? null}
              isMember={isMember}
              canRequestToJoin={canRequestToJoin}
              joinStatus={existingRequest?.status ?? null}
            />
          )}

          {canInternal ? (
            <div className="mt-8 border-t border-gray-100 pt-6 space-y-5" data-testid="project-internal">
              {(p.startDate || p.endDate) && (
                <p className="text-sm text-gray-500">{fmt(p.startDate)} – {fmt(p.endDate)}</p>
              )}
              {p.goals && (
                <div>
                  <h2 className="text-sm font-semibold text-gray-900 mb-1">{t.projects.goalsLabel}</h2>
                  <p className="text-sm text-gray-700 whitespace-pre-wrap">{p.goals}</p>
                </div>
              )}
              <div>
                <h2 className="text-sm font-semibold text-gray-900 mb-1.5" data-testid="project-team-heading">
                  {t.projects.team} ({team.length})
                </h2>
                {team.length === 0 ? (
                  <p className="text-sm text-gray-400">{t.projects.noMembers}</p>
                ) : (
                  <ul className="space-y-1" data-testid="project-team">
                    {team.map((m) => (
                      <li key={m.id} className="flex flex-wrap items-center gap-2 text-sm">
                        {/* Teammates are reachable from the roster: signed-in
                            viewers get the card, a public visitor never reaches
                            this branch (canInternal gates the whole block). */}
                        <span className="text-gray-800">
                          {/* No role hint: TeamMember.role is the *project*
                              role (an OWNER can be a mentee, #1222), so the
                              profile link waits for the loaded account role. */}
                          <PersonHoverCard personId={m.id} name={m.fullName} />
                        </span>
                        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-500">{roleLabel(m)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-1.5 text-xs text-gray-400">{interns} {t.projects.members}</p>
              </div>

              {/* A MENTEE owner manages their roster too; their add pickers
                  offer only the people they are connected to (#2272). */}
              {isLead && viewer && (
                <ProjectMembersPanel projectId={id} myId={viewer.user.id} viewerRole={viewer.user.role} isPublic={p.isPublic} />
              )}

              {isLead && <ProjectJoinRequests projectId={id} />}

              <ProjectWeeklyMeeting projectId={id} canManage={isLead} canStartInstant={canStartMeeting} projectName={p.name} team={team} closed={!isRunningProject(p.status)} />

              {viewer && (
                <ProjectGoals projectId={id} myId={viewer.user.id} canLead={isLead} isMember={isMember} />
              )}
            </div>
          ) : (
            <p className="text-xs text-gray-400 mt-6">{interns} {t.projects.members}</p>
          )}
          {/* Finished work takes nobody in any more. */}
          {!session && p.status === 'ACTIVE' && <JoinHint text={t.projects.joinHint} backTo={`/projects/${id}`} orgId={p.orgId} testId="project-join-hint" />}
        </div>
      </div>
  );

  // A visitor without an account may have come straight from a search result:
  // the site's own header and footer, like the list this project comes from.
  if (!session) {
    return (
      <PublicShell breadcrumb={{ name: p.name, path: `/projects/${id}`, parent: { name: t.projects.showcaseTitle, path: '/projects' } }}>
        <div className="px-3 py-6 sm:px-4 sm:py-12">{body}</div>
      </PublicShell>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-50">
      {/* This route lives outside the admin/mentor shell (a public visitor has to
          be able to read it), so without a bar of its own the app's header simply
          vanished when you opened a project — on a phone, where there is no
          sidebar either, that left the screen with no title and no way back into
          the app (#51 follow-up). */}
      <header className="border-b border-gray-200 bg-white/80 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-2xl items-center gap-2 px-3 sm:px-4">
          <Link href={roleHome(session.user.role)} className="flex min-w-0 items-center gap-2">
            <BrandWordmark oneLine />
          </Link>
        </div>
      </header>
      <main id="main-content" className="px-3 py-6 sm:px-4 sm:py-12">
        {body}
      </main>
    </div>
  );
}
