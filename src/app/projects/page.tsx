import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import { PublicLink as Link } from '@/components/landing/PublicLink';
import { notFound } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { Github, ExternalLink, ArrowLeft } from 'lucide-react';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { publicOrgWhere } from '@/lib/publicScope';
import { getServerDictionary, resolveRequestVertical } from '@/i18n/server';
import { JoinHint } from '@/components/landing/JoinHint';
import { PublicShell } from '@/components/landing/PublicShell';
import { hasSessionCookie } from '@/lib/sessionCookie';
import { roleHome } from '@/lib/roleHome';
import { DEFAULT_VERTICAL, VERTICAL_KEYS, verticalHasCapability } from '@/lib/verticals';

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata((t) => ({ title: t.projects.showcaseTitle, description: t.projects.showcaseSubtitle }));
}


export const dynamic = 'force-dynamic';

// Public showcase of community/company projects opted into visibility.
export default async function PublicProjectsPage() {
  const { t } = await getServerDictionary();

  // WHICH PRODUCT'S SHOWCASE IS THIS (#2457)?
  //
  // The query below used to be `{ isPublic: true }` with no scope at all, so
  // one deployment serving two products listed every tenant's public projects
  // in one grid, owner names included. Not a privacy breach — the rows are
  // opt-in public — but a marketing visitor was reading an internship showcase
  // and vice versa, which is the thing epic #2348 exists to stop. The route is
  // public, so there is no session to scope by; the signal is the same one the
  // landing uses (`resolveRequestVertical`: the signed-in org first, the request
  // host second).
  //
  // MARKETING answers 404, not an empty grid. "Projects" is the internship
  // product's team/task workspace and MARKETING does not carry the `projects`
  // capability at all (#2473/#2499) — its nav does not offer this route and its
  // APIs refuse to write one. An empty state would claim the product has a
  // showcase that nobody has published to; `notFound()` says the honest thing,
  // that this page is not part of this product. The capability set decides it,
  // so a vertical that later gains `projects` gets the showcase with no edit
  // here.
  //
  // TRUST NOTE: this is exactly the COSMETIC use of the host signal that
  // hostVertical.ts permits — the rows are already public on their own host, so
  // a forged X-Forwarded-Host reveals nothing that visiting the other host
  // would not. Never extend this pattern to non-public rows.
  const vertical = await resolveRequestVertical();
  if (!verticalHasCapability(vertical, 'projects')) notFound();

  // The default vertical is "everything that is not another vertical", not
  // `org.vertical = 'INTERNSHIP'`: `Project.orgId` is nullable (rows that
  // predate multi-tenancy) and `toVerticalKey` resolves any unrecognised stored
  // key to the default, so an equality filter here would quietly drop legacy
  // projects out of the live showcase.
  const otherVerticals = VERTICAL_KEYS.filter((key) => key !== vertical);
  const verticalScope =
    vertical === DEFAULT_VERTICAL
      ? { OR: [{ orgId: null }, { org: { vertical: { notIn: otherVerticals } } }] }
      : { org: { vertical } };
  const session = (await hasSessionCookie()) ? await getServerSession(authOptions) : null;
  // Signed-in visitors arrive here from inside the app (e.g. "Browse the project
  // showcase" on /portal/projects), but this route lives outside the role shell,
  // so there is no sidebar to walk back through — send them to their own
  // dashboard. Anonymous visitors get the landing page. Same shape as the
  // project detail page (#51 follow-up, #1159).
  const backHref = session ? roleHome(session.user.role) : '/';
  const backLabel = session ? t.projects.backDashboard : t.projects.backHome;
  // Who may send a join request: the same roles as on the project page.
  const canAskToJoin = session?.user.role === 'MENTEE' || session?.user.role === 'MENTOR';
  const projects = await prisma.project.findMany({
    where: { isPublic: true, ...verticalScope, ...(await publicOrgWhere()) },
    orderBy: { updatedAt: 'desc' },
    select: {
      id: true, name: true, description: true, technologies: true, repoUrl: true, demoUrl: true,
      ownerType: true, ownerUser: { select: { fullName: true } }, ownerCompany: { select: { name: true } },
    },
  });

  // A project that says what it is comes before one that is only a name so far.
  const shown = [...projects.filter((p) => p.description?.trim()), ...projects.filter((p) => !p.description?.trim())];

  return (
    <PublicShell breadcrumb={{ name: t.projects.showcaseTitle, path: '/projects' }}>
      <div className="max-w-5xl mx-auto px-4 py-12">
        <Link
          href={backHref}
          data-testid="showcase-back"
          className="inline-flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700 mb-6"
        >
          <ArrowLeft className="h-4 w-4" /> {backLabel}
        </Link>
        <h1 className="text-3xl font-bold text-gray-900">{t.projects.showcaseTitle}</h1>
        <p className="text-gray-500 mt-2 mb-8">
          {t.projects.showcaseSubtitle}
          {canAskToJoin && projects.length > 0 && <> {t.projects.showcaseOpenHint}</>}
        </p>
        {projects.length === 0 ? (
          <div>
            <p className="text-gray-400">{t.projects.noPublic}</p>
            {/* "Ask your mentor" only helps somebody who has one. */}
            {session && <p className="text-sm text-gray-500 mt-2">{t.projects.noPublicHint}</p>}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {shown.map((p) => {
              const tech = Array.isArray(p.technologies) ? (p.technologies as string[]) : [];
              const owner = p.ownerType === 'COMPANY' ? p.ownerCompany?.name : p.ownerUser?.fullName;
              return (
                <div key={p.id} className="bg-white rounded-2xl border border-gray-100 p-6 hover:shadow-lg transition-shadow">
                  <Link href={`/projects/${p.id}`} className="text-lg font-semibold text-gray-900 hover:text-blue-600">{p.name}</Link>
                  {owner && <p className="text-xs text-gray-500 mt-0.5">{t.projects.by} {owner}</p>}
                  {p.description && <p className="text-sm text-gray-600 mt-2 line-clamp-3">{p.description}</p>}
                  <div className="flex flex-wrap gap-1 mt-3">
                    {tech.map((x) => <span key={x} className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 text-xs">{x}</span>)}
                  </div>
                  <div className="flex gap-3 mt-3 text-xs">
                    {p.repoUrl && <a href={p.repoUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-gray-600 hover:text-blue-600"><Github className="h-3.5 w-3.5" />{t.projects.repo}</a>}
                    {p.demoUrl && <a href={p.demoUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-gray-600 hover:text-blue-600"><ExternalLink className="h-3.5 w-3.5" />{t.projects.demo}</a>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {!session && (
          <JoinHint
            text={projects.length > 0 ? t.projects.showcaseJoinHint : t.landing.stories.joinHint}
            backTo="/projects"
            testId="showcase-join-hint"
          />
        )}
      </div>
    </PublicShell>
  );
}
