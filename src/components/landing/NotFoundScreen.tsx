'use client';

import Link from 'next/link';
import { AnalyticsScripts } from '@/components/AnalyticsScripts';
import { useT } from '@/i18n/client';
import { PublicFooterView, type PublicFooterFacts } from './PublicFooterView';
import { UrlLocaleProvider } from './PublicClientLink';
import { PublicHeader } from './PublicHeader';

export type NotFoundScreenProps = {
  copy: { title: string; description: string; backHome: string };
  /** Where a reader of this area goes instead of home. */
  forward?: { href: string; label: string };
  /** False where the general sign-up doors would lead a reader into the wrong place. */
  offerDoors?: boolean;
  /** The showcase link's label, or null where the product has no showcase. */
  showcase: string | null;
  header: { showRegister: boolean; showDemo: boolean; showSignup: boolean; dashboardHref?: string };
  footer: PublicFooterFacts;
};

/**
 * The 404 page: the public chrome around one message. It looks like
 * <PublicShell> and is not one, because PublicShell is a server component. Why
 * that matters here is explained in src/app/not-found.tsx.
 */
export function NotFoundScreen({ copy, forward, offerDoors = true, showcase, header, footer }: NotFoundScreenProps) {
  const t = useT();
  const n = t.publicNav;
  // Somebody signed in has an account already: "Register" and "Become a mentor"
  // are not for them. Their way out of a dead link is their own dashboard.
  const dashboardHref = header.dashboardHref;
  const doors = footer.isMarketing || dashboardHref || !offerDoors
    ? []
    : [
        ...(header.showRegister ? [{ href: '/auth/register', label: n.register }] : []),
        { href: '/apply-as-mentor', label: n.becomeMentor },
        { href: '/for-companies', label: n.forCompanies },
      ];

  return (
    <UrlLocaleProvider value={footer.urlLocale}>
    <div className="min-h-screen flex flex-col bg-gradient-to-br from-blue-50 via-white to-indigo-50 dark:from-gray-950 dark:via-gray-900 dark:to-gray-950">
      <PublicHeader {...header} hideInternshipLinks={footer.isMarketing} urlLocale={footer.urlLocale} />
      <main id="main-content" className="flex-1">
        <section className="flex min-h-[60vh] items-center justify-center px-4 py-16">
          <div className="w-full max-w-3xl text-center">
            <p className="text-6xl font-bold text-blue-600">404</p>

            <h1 className="mt-4 text-2xl font-bold text-gray-900 dark:text-gray-100">
              {copy.title}
            </h1>

            <p className="mt-2 text-gray-500 dark:text-gray-400">
              {copy.description}
            </p>

            <Link
              href={forward?.href ?? dashboardHref ?? '/'}
              data-testid="not-found-back"
              className="mt-6 inline-block rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-700"
            >
              {forward?.label ?? (dashboardHref ? n.dashboard : copy.backHome)}
            </Link>

            {/* Every door can be gated away, and an empty grid would leave a
                stripe of blank space under the button — render nothing instead. */}
            {doors.length > 0 && (
              <div className="mt-10 grid gap-4 sm:grid-cols-3">
                {doors.map((door) => (
                  <Link
                    key={door.href}
                    href={door.href}
                    className="rounded-xl border border-gray-200 bg-white p-5 text-sm font-medium text-gray-800 shadow-sm transition hover:border-blue-300 hover:shadow-md dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
                  >
                    {door.label}
                  </Link>
                ))}
              </div>
            )}

            <div className="mt-6 flex flex-wrap justify-center gap-4 text-sm">
              <Link href="/features" className="text-blue-600 hover:underline">
                {n.features}
              </Link>

              {showcase && (
                <Link href="/projects" className="text-blue-600 hover:underline">
                  {showcase}
                </Link>
              )}
            </div>
          </div>
        </section>
      </main>
      <PublicFooterView nav={t.publicNav} {...footer} />
      <AnalyticsScripts />
    </div>
    </UrlLocaleProvider>
  );
}
