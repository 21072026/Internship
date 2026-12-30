import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { Quote } from 'lucide-react';
import { PublicLink as Link } from '@/components/landing/PublicLink';
import { getServerDictionary } from '@/i18n/server';
import { signUpDoorForHost } from '@/lib/joinLink';
import { requestHostHeader } from '@/lib/publicHostOrg';
import { requestSession } from '@/lib/requestSession';
import { listPublishedStories } from '@/lib/testimonials';
import { publicOrgWhere } from '@/lib/publicScope';
import { PublicShell } from '@/components/landing/PublicShell';
import { requestVerticalHas, requireVerticalCapability } from '@/lib/verticalPage';

export async function generateMetadata(): Promise<Metadata> {
  // Emitted on the page's 404 too (see /for-companies).
  if (!(await requestVerticalHas('mentorship'))) return {};
  return pageMetadata((t) => ({ title: t.landing.stories.pageTitle, description: t.landing.stories.pageSubtitle }), '/stories/opengraph-image');
}


// Published, consent-gated success stories (#1100). The honesty rule from
// docs/landing-value-proposition.md §4.2 applies here too: with zero
// published stories this page is a 404, never an empty shell or a
// "testimonials coming soon" placeholder.
export const dynamic = 'force-dynamic';

export default async function StoriesPage() {
  // Mentees' and mentors' stories, read from every organization on our own host, and from
  // the tenant's on its own domain — the
  // `mentorship` module's page (src/lib/verticalPage.ts); the marketing host's
  // sitemap and landing already leave it out, and so does its URL now.
  await requireVerticalCapability('mentorship');
  const stories = await listPublishedStories(50, await publicOrgWhere());
  if (stories.length === 0) notFound();
  const { t, locale } = await getServerDictionary();
  const S = t.landing.stories;
  const session = await requestSession();
  const door = session ? null : await signUpDoorForHost(requestHostHeader(await headers()));

  return (
    <PublicShell breadcrumb={{ name: S.pageTitle, path: '/stories' }}>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100 mb-2">{S.pageTitle}</h1>
        <p className="text-gray-500 dark:text-gray-400 mb-10">{S.pageSubtitle}</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5" data-testid="stories-list">
          {stories.map((s) => (
            <figure key={s.id} className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-6" data-testid={`story-${s.id}`}>
              <Quote className="h-5 w-5 text-blue-600 mb-3" aria-hidden="true" />
              <blockquote className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed">“{s.excerpt}”</blockquote>
              <figcaption className="mt-4 text-sm">
                {s.profileUrl ? (
                  <Link href={s.profileUrl} className="font-medium text-gray-900 dark:text-gray-100 hover:underline">
                    {s.name}
                  </Link>
                ) : (
                  <span className="font-medium text-gray-900 dark:text-gray-100">{s.name}</span>
                )}
                <span className="text-gray-400"> · {S.roles[s.role]}</span>
                <span className="block text-xs text-gray-400 mt-0.5">
                  {new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(new Date(s.publishedAt))}
                </span>
              </figcaption>
            </figure>
          ))}
        </div>
        {/* A reader who got this far has a reason to go on; a member has a home already. */}
        {!session && (
          <div className="mt-10 rounded-xl border border-blue-200 bg-blue-50 p-6 text-center" data-testid="stories-next">
            <p className="text-gray-800">{S.joinHint}</p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
              {door && <Link href={door} className="inline-flex min-h-[44px] items-center rounded-lg bg-blue-600 px-5 text-sm font-medium text-white hover:bg-blue-700">{t.auth.createAccount}</Link>}
              <Link href="/for-companies" className="inline-flex min-h-[44px] items-center text-sm font-medium text-blue-700 underline hover:no-underline">{S.joinCompany}</Link>
            </div>
          </div>
        )}
      </div>
    </PublicShell>
  );
}
