import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { MapPin } from 'lucide-react';
import { getServerDictionary } from '@/i18n/server';
import { JoinHint } from '@/components/landing/JoinHint';
import { OwnEmployerNote } from '@/components/landing/OwnEmployerNote';
import { PublicLink } from '@/components/landing/PublicLink';
import { PublicShell } from '@/components/landing/PublicShell';
import { JsonLd } from '@/components/JsonLd';
import { contentLang } from '@/lib/contentLanguage';
import { employerOrgId, loadPublicRole } from '@/lib/employerPageStore';
import { employerReader } from '@/lib/employerReader';
import { jobPostingJsonLd } from '@/lib/jobPosting';
import { socialMetadata } from '@/lib/pageMetadata';
import { formatDate } from '@/lib/relativeTime';
import { pageSiteUrl } from '@/lib/siteUrl';
import { snippet } from '@/lib/snippet';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ slug: string; id: string }> };

async function roleFor({ slug, id }: { slug: string; id: string }) {
  const orgId = await employerOrgId(await headers());
  return orgId ? loadPublicRole(orgId, slug, id) : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, id } = await params;
  const role = await roleFor({ slug, id });
  if (!role) return {};
  const { t } = await getServerDictionary();
  const copy = {
    title: t.employerPage.roleMetaTitle.replace('{role}', role.title).replace('{company}', role.employer.name),
    description: snippet(role.description) ?? t.employerPage.metaDescription.replace('{company}', role.employer.name),
  };
  return { ...copy, ...(await socialMetadata(copy, `/employers/${slug}/jobs/${id}/opengraph-image`)) };
}

// /employers/[slug]/jobs/[id] (#4565, docs/employer-page.md) — one open role of
// a published employer, readable without an account. Applying stays where it
// was, on the signed-in job board.
export default async function PublicRolePage({ params }: Props) {
  const { slug, id } = await params;
  const role = await roleFor({ slug, id });
  if (!role) notFound();
  const orgId = await employerOrgId(await headers());
  const [{ t, locale }, reader] = await Promise.all([getServerDictionary(), employerReader(orgId, slug)]);
  const e = t.employerPage;
  const { employer } = role;
  const origin = await pageSiteUrl();
  const path = `/employers/${slug}/jobs/${id}`;
  const posting = jobPostingJsonLd({
    ...role,
    url: `${origin}${path}`,
    employer: { ...employer, logo: employer.logoUrl ? new URL(employer.logoUrl, origin).toString() : null },
  });
  const apply = `/portal/jobs/${id}`;

  return (
    <PublicShell breadcrumb={{ name: role.title, path, parent: { name: employer.name, path: `/employers/${slug}` } }}>
      {posting && <JsonLd data={posting} />}
      <div className="mx-auto max-w-3xl px-4 py-12" data-testid="public-role">
        <PublicLink href="/employers" className="mb-6 inline-flex min-h-[44px] items-center text-sm text-blue-700 hover:underline dark:text-blue-400" data-testid="all-employers">← {e.all}</PublicLink>
        {reader === 'owner' && <OwnEmployerNote role href={`/company/requisitions/${id}`} />}
        <div className="flex items-start gap-4">
          {employer.logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- the company's uploaded logo, not a local asset
            <img src={employer.logoUrl} alt="" className="h-16 w-16 flex-shrink-0 rounded-lg border border-gray-200 bg-white object-contain" />
          )}
          <div className="min-w-0">
            <h1 className="break-words text-3xl font-bold text-gray-900">{role.title}</h1>
            <PublicLink href={`/employers/${slug}`} className="mt-1 inline-block text-blue-700 hover:underline dark:text-blue-400" data-testid="public-role-employer">
              {employer.name}
            </PublicLink>
            <p className="mt-2 flex flex-wrap items-center gap-3 text-sm text-gray-600">
              {role.city && <span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4" aria-hidden="true" />{role.city}</span>}
              {role.workMode && <span>{role.workMode}</span>}
              {role.startDate && <span>{e.starts.replace('{date}', formatDate(role.startDate, locale))}</span>}
            </p>
          </div>
        </div>

        {role.description && (
          <p lang={contentLang(role.description)} className="mt-8 whitespace-pre-line break-words text-gray-700" data-testid="public-role-description">{role.description}</p>
        )}

        {role.skills.length > 0 && (
          <section className="mt-8">
            <h2 className="text-xl font-semibold text-gray-900">{e.skills}</h2>
            <ul className="mt-3 flex flex-wrap gap-2 text-sm">
              {role.skills.map((s) => <li key={s} className="rounded-full bg-gray-100 px-3 py-1 text-gray-700">{s}</li>)}
            </ul>
          </section>
        )}

        {reader === 'candidate' && (
          <Link href={apply} className="mt-8 inline-flex min-h-[44px] items-center rounded-lg bg-blue-600 px-5 text-sm font-medium text-white hover:bg-blue-700" data-testid="public-role-apply">
            {e.apply}
          </Link>
        )}
        {reader === 'visitor' && (
          <JoinHint text={e.roleApplyHint} backTo={apply} orgId={orgId} testId="public-role-apply-hint" />
        )}
      </div>
    </PublicShell>
  );
}
