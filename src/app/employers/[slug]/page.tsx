import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { ExternalLink, MapPin } from 'lucide-react';
import { getServerDictionary } from '@/i18n/server';
import { PublicLink as Link } from '@/components/landing/PublicLink';
import { PublicShell } from '@/components/landing/PublicShell';
import { employerOrgId, hasEmployerDirectory, loadPublicEmployer } from '@/lib/employerPageStore';
import { socialMetadata } from '@/lib/pageMetadata';
import { pageSiteUrl } from '@/lib/siteUrl';
import { snippet } from '@/lib/snippet';
import { JsonLd } from '@/components/JsonLd';
import { JoinHint } from '@/components/landing/JoinHint';
import { OwnEmployerNote } from '@/components/landing/OwnEmployerNote';
import { employerReader } from '@/lib/employerReader';
import { formatDate } from '@/lib/relativeTime';
import { contentLang } from '@/lib/contentLanguage';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ slug: string }> };

// The employer the HOST's tenant publishes at this slug, or null. The same
// rule as GET /api/public/employers/[slug]: opted in AND verified, else 404.
async function employerFor(slug: string) {
  const orgId = await employerOrgId(await headers());
  return orgId ? loadPublicEmployer(orgId, slug) : null;
}

// Its own title and description (#1376 is the site-wide gap; this page does not
// add to it). The description is the company's own copy, cut to a snippet.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const employer = await employerFor(slug);
  if (!employer) return {};
  const { t } = await getServerDictionary();
  const copy = {
    title: t.employerPage.metaTitle.replace('{company}', employer.name),
    description: snippet(employer.about) ?? t.employerPage.metaDescription.replace('{company}', employer.name),
  };
  return { ...copy, ...(await socialMetadata(copy, `/employers/${slug}/opengraph-image`)) };
}

// /employers/[slug] (#1867, docs/employer-page.md) — what a candidate may learn
// about an employer: its own copy, industry, size, website and open roles.
// Never its contact e-mail or address.
export default async function EmployerPage({ params }: Props) {
  const { slug } = await params;
  const employer = await employerFor(slug);
  if (!employer) notFound();
  const [{ t, locale }, requestHeaders] = await Promise.all([getServerDictionary(), headers()]);
  const e = t.employerPage;
  const orgId = await employerOrgId(requestHeaders);
  const [listed, reader] = await Promise.all([hasEmployerDirectory(orgId), employerReader(orgId, slug)]);
  // A closed role list is read on the board, which only a candidate (or a visitor, after signing in) can open.
  const roleHref = (id: string) =>
    employer.publicRoles ? `/employers/${slug}/jobs/${id}` : reader === 'owner' ? `/company/requisitions/${id}` : reader === 'other' ? null : `/portal/jobs/${id}`;

  return (
    <PublicShell breadcrumb={{ name: employer.name, path: `/employers/${slug}`, parent: listed ? { name: e.directoryTitle, path: '/employers' } : undefined }}>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'Organization',
          name: employer.name,
          ...(employer.about ? { description: employer.about } : {}),
          ...(employer.logoUrl ? { logo: new URL(employer.logoUrl, await pageSiteUrl()).toString() } : {}),
          ...(employer.websiteUrl ? { url: employer.websiteUrl } : {}),
        }}
      />
      <div className="mx-auto max-w-3xl px-4 py-12" data-testid="employer-page">
        {listed && <Link href="/employers" className="mb-6 inline-flex min-h-[44px] items-center text-sm text-blue-700 hover:underline dark:text-blue-400" data-testid="all-employers">← {e.all}</Link>}
        {reader === 'owner' && <OwnEmployerNote href="/company/profile" />}
        <div className="flex items-center gap-4">
          {employer.logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- the company's uploaded logo, not a local asset
            <img src={employer.logoUrl} alt="" className="h-16 w-16 shrink-0 rounded-lg border border-gray-200 object-contain bg-white" />
          )}
          <div className="min-w-0">
            <h1 className="text-3xl font-bold text-gray-900 break-words">{employer.name}</h1>
            <div className="mt-2 flex flex-wrap gap-2 text-sm">
              {employer.industry && <span className="rounded-full bg-gray-100 px-3 py-1 text-gray-700">{employer.industry}</span>}
              {employer.size && <span className="rounded-full bg-gray-100 px-3 py-1 text-gray-700">{e.size.replace('{size}', employer.size)}</span>}
            </div>
          </div>
        </div>

        {employer.websiteUrl && (
          <a
            href={employer.websiteUrl}
            rel="noopener nofollow"
            target="_blank"
            className="mt-4 inline-flex items-center gap-1 text-blue-700 hover:underline dark:text-blue-400"
            data-testid="employer-website"
          >
            {e.website}
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </a>
        )}

        {employer.about && (
          <section className="mt-8">
            <h2 className="text-xl font-semibold text-gray-900">{e.about}</h2>
            <p lang={contentLang(employer.about)} className="mt-2 whitespace-pre-line text-gray-700">{employer.about}</p>
          </section>
        )}

        <section className="mt-10" aria-labelledby="employer-roles">
          <h2 id="employer-roles" className="text-xl font-semibold text-gray-900">{e.openRoles}</h2>
          {employer.roles.length === 0 ? (
            <p className="mt-3 text-gray-600" data-testid="employer-no-roles">{e.noRoles}</p>
          ) : (
            <ul className="mt-3 divide-y divide-gray-200 rounded-lg border border-gray-200" data-testid="employer-roles">
              {employer.roles.map((r) => {
                const href = roleHref(r.id);
                return (
                <li key={r.id} className="p-4">
                  {href ? <Link href={href} className="font-medium text-blue-700 hover:underline dark:text-blue-400">{r.title}</Link> : <span className="font-medium text-gray-900">{r.title}</span>}
                  <p className="mt-1 flex flex-wrap items-center gap-3 text-sm text-gray-600">
                    {r.city && <span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4" aria-hidden="true" />{r.city}</span>}
                    {r.workMode && <span>{r.workMode}</span>}
                    {r.startDate && <span>{e.starts.replace('{date}', formatDate(r.startDate, locale))}</span>}
                  </p>
                </li>
                );
              })}
            </ul>
          )}
          {employer.roles.length > 0 && reader === 'visitor' && (
            <JoinHint text={e.applyHint} backTo={employer.roles.length === 1 ? `/portal/jobs/${employer.roles[0].id}` : `/employers/${slug}`} orgId={orgId} testId="employer-apply-hint" />
          )}
        </section>
      </div>
    </PublicShell>
  );
}
