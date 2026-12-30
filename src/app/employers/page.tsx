import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { MapPin } from 'lucide-react';
import { getServerDictionary } from '@/i18n/server';
import { JoinHint } from '@/components/landing/JoinHint';
import { PublicLink } from '@/components/landing/PublicLink';
import { PublicShell } from '@/components/landing/PublicShell';
import { employerOrgId, hasEmployerDirectory, loadEmployerDirectory } from '@/lib/employerPageStore';
import { employerReader } from '@/lib/employerReader';
import { pageMetadata } from '@/lib/pageMetadata';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  // Emitted on the page's 404 too (see /for-companies).
  if (!(await hasEmployerDirectory(await employerOrgId(await headers())))) return {};
  return pageMetadata((t) => ({ title: t.employerPage.directoryTitle, description: t.employerPage.directoryDescription }));
}

// /employers (docs/employer-page.md) — the companies of the host's tenant
// that opened their page and their roles to everyone, and those roles.
export default async function EmployersPage() {
  const orgId = await employerOrgId(await headers());
  const { employers, roles } = orgId ? await loadEmployerDirectory(orgId) : { employers: [], roles: [] };
  if (employers.length === 0) notFound();
  const { t } = await getServerDictionary();
  const e = t.employerPage;

  return (
    <PublicShell breadcrumb={{ name: e.directoryTitle, path: '/employers' }}>
      <div className="mx-auto max-w-4xl px-4 py-12" data-testid="employer-directory">
        <h1 className="text-3xl font-bold text-gray-900">{e.directoryTitle}</h1>
        <p className="mt-2 max-w-2xl text-gray-600">{e.directoryDescription}</p>

        {roles.length > 0 && (
          <section className="mt-10" aria-labelledby="directory-roles">
            <h2 id="directory-roles" className="text-xl font-semibold text-gray-900">{e.openRoles}</h2>
            <ul className="mt-3 divide-y divide-gray-200 dark:divide-gray-700 rounded-lg border border-gray-200 bg-white" data-testid="directory-roles">
              {roles.map((r) => (
                <li key={r.path} className="p-4">
                  <PublicLink href={r.path} className="break-words font-medium text-blue-700 hover:underline dark:text-blue-400">{r.title}</PublicLink>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-600">
                    <span>{r.company}</span>
                    {r.city && <span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4" aria-hidden="true" />{r.city}</span>}
                    {r.workMode && <span>{r.workMode}</span>}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="mt-10" aria-labelledby="directory-employers">
          <h2 id="directory-employers" className="text-xl font-semibold text-gray-900">{e.employers}</h2>
          <ul className="mt-3 grid gap-4 sm:grid-cols-2" data-testid="directory-employers">
            {employers.map((c) => (
              <li key={c.slug} className="relative flex items-center gap-4 rounded-lg border border-gray-200 bg-white p-4 hover:border-blue-300">
                {c.logoUrl && (
                  // eslint-disable-next-line @next/next/no-img-element -- the company's uploaded logo, not a local asset
                  <img src={c.logoUrl} alt="" className="h-12 w-12 flex-shrink-0 rounded-lg border border-gray-200 bg-white object-contain" />
                )}
                <div className="min-w-0">
                  <PublicLink href={`/employers/${c.slug}`} className="break-words font-medium text-blue-700 after:absolute after:inset-0 hover:underline dark:text-blue-400">{c.name}</PublicLink>
                  {c.industry && <p className="text-sm text-gray-600">{c.industry}</p>}
                  {c.openRoles > 0 && <p className="text-sm text-gray-600">{e.openRolesCount.replace('{count}', String(c.openRoles))}</p>}
                </div>
              </li>
            ))}
          </ul>
        </section>

        {(await employerReader(orgId)) === 'visitor' && <JoinHint text={e.directoryHint} backTo="/portal/jobs" orgId={orgId} testId="directory-join-hint" />}
        <p className="mt-6 text-sm text-gray-600">
          <PublicLink href="/for-companies" className="text-blue-700 hover:underline dark:text-blue-400">{e.directoryForCompanies}</PublicLink>
        </p>
      </div>
    </PublicShell>
  );
}
