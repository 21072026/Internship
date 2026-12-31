import { headers } from 'next/headers';
import { getServerSession } from 'next-auth';
import { signUpDoorForHost } from '@/lib/joinLink';
import { requestHostHeader } from '@/lib/publicHostOrg';
import { demoFormOpen } from '@/lib/demoForm';
import { selfServeSignupEnabled } from '@/lib/selfServeSignup';
import { authOptions } from '@/lib/auth';
import { hasSessionCookie } from '@/lib/sessionCookie';
import { requestSession } from '@/lib/requestSession';
import { roleHome } from '@/lib/roleHome';
import { PublicHeader } from './PublicHeader';
import { PublicFooter } from './PublicFooter';
import { resolveRequestVertical } from '@/i18n/server';
import { AnalyticsScripts } from '@/components/AnalyticsScripts';
import { HydrationSlot } from '@/components/HydrationSlot';
import { JsonLd } from '@/components/JsonLd';
import { getServerDictionary, urlLocale } from '@/i18n/server';
import { pageSiteUrl, requestSiteUrl } from '@/lib/siteUrl';
import { UrlLocaleProvider } from '@/components/landing/PublicClientLink';
import { localizeHref } from '@/lib/localePath';
import { hostBrand, requestProductName } from '@/lib/hostBrand';
import { brandAssetPath } from '@/lib/brandRule';
import { GITHUB_URL, FOUNDER_NAME, FOUNDER_URL } from './links';

/** A tenant's own domain has a sign-up only while that tenant's link is open; without one, "Register" would lead to a closed page. */
async function hasSignUpDoor(): Promise<boolean> {
  return (await signUpDoorForHost(requestHostHeader(await headers()))) !== null;
}

/**
 * The header's request-bound props, for the 404 screen (src/app/not-found.tsx),
 * which wears the same header without this shell. The shell below resolves the
 * same three from the values it already has.
 */
export async function publicHeaderFacts() {
  const session = (await hasSessionCookie()) ? await requestSession() : null;
  const isMarketing = (await resolveRequestVertical()) === 'MARKETING';
  return {
    showRegister: !session && !isMarketing && (await hasSignUpDoor()),
    showDemo: !session && (await demoFormOpen()),
    showSignup: !session && !isMarketing && selfServeSignupEnabled(),
    dashboardHref: session ? roleHome(session.user.role) : undefined,
  };
}

/**
 * Frame for every public page (#1197): same header, same background, same
 * footer, everywhere.
 *
 * It also supplies `#main-content` — the target of the skip-to-content link the
 * root layout renders. Only the signed-in shell had that anchor, so on every
 * public page the first thing a keyboard or screen-reader user hit was a link
 * that went nowhere.
 *
 * The footer is pinned below the fold on short pages (`flex-1` on main) so the
 * legal pages don't end in a strip of chrome halfway up the screen.
 *
 * `showRegister={false}` for the company path: companies have no self-service
 * sign-up (#1102/#1104), so a "Register" button there would send them into the
 * mentee flow. Everything else about the chrome stays identical.
 */
export async function PublicShell({
  children,
  showRegister = true,
  breadcrumb,
}: {
  children: React.ReactNode;
  showRegister?: boolean;
  /**
   * A sub-page's place under the landing (#1382): its own heading and path,
   * emitted as a schema.org BreadcrumbList. The landing passes none.
   */
  /** `parent`: the list page this one belongs to, for a page two levels down. */
  breadcrumb?: { name: string; path: string; parent?: { name: string; path: string } };
}) {
  // These pages are public but not only for the public (#1203): a signed-in user
  // reaches /release-notes from the sidebar version footer, and /privacy or
  // /terms from a consent screen. Showing them "Sign In / Register" told them
  // they had been logged out. Resolved here, on the server, so the header is
  // right in the first byte — a client-side useSession() would render the
  // signed-out chrome first and swap it a moment later, which looks like the
  // very bug it would be fixing.
  const session = (await hasSessionCookie()) ? await getServerSession(authOptions) : null;
  const dashboardHref = session ? roleHome(session.user.role) : undefined;
  // Which product's chrome (#2500). The header is a client component (the menu
  // needs state) so it cannot resolve the vertical itself; the shell resolves
  // it here — session-first, host-second — and hands down one flag. A
  // marketing host's header drops the partner-company pitch and the intern
  // project showcase, which describe the mentoring product.
  const vertical = await resolveRequestVertical();
  const isMarketing = vertical === 'MARKETING';

  // Structured data (#1382). The product as an Organization whose founder is a
  // PERSON: the sole rights holder is a natural person (CLAUDE.md → Licensing &
  // IP), so no company is named here. Absolute URLs from the request host
  // (#2488) — a crawler resolves nothing relative.
  const origin = await requestSiteUrl();
  const pageOrigin = breadcrumb ? await pageSiteUrl() : origin;
  const { t } = await getServerDictionary();
  // A trail on a language URL names that language's addresses, like the canonical (#1386).
  const lang = await urlLocale();
  const organization = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: await requestProductName(vertical),
    url: `${origin}/`,
    logo: `${origin}${isMarketing ? '/icon-core-192.png' : '/apple-touch-icon.png'}`,
    sameAs: [GITHUB_URL],
    founder: { '@type': 'Person', name: FOUNDER_NAME, url: FOUNDER_URL },
  };
  // A host mapped to an organization with a generated icon set (#2922) names
  // that icon as the logo; every other host keeps the line above.
  const brand = await hostBrand();
  if (brand.source === 'org' && brand.markVersion) organization.logo = `${origin}${brandAssetPath(brand.markVersion, 'icon-192')}`;
  const breadcrumbList = breadcrumb && {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { name: t.publicNav.home, path: '/' },
      ...(breadcrumb.parent ? [breadcrumb.parent] : []),
      breadcrumb,
    ].map(({ name, path }, i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${pageOrigin}${localizeHref(path, lang)}` })),
  };

  return (
    <UrlLocaleProvider value={lang}>
    <div className="min-h-screen flex flex-col bg-gradient-to-br from-blue-50 via-white to-indigo-50 dark:from-gray-950 dark:via-gray-900 dark:to-gray-950">
      {/* A marketing host is invitation-only (#2501): no self-serve Register
          button — token-less sign-up would mint a MENTEE in the internship org. */}
      <PublicHeader showRegister={showRegister && !session && !isMarketing && (await hasSignUpDoor())} showDemo={!session && (await demoFormOpen())} showSignup={!session && !isMarketing && selfServeSignupEnabled()} dashboardHref={dashboardHref} hideInternshipLinks={isMarketing} urlLocale={lang} />
      <main id="main-content" className="flex-1">
        <HydrationSlot>{children}</HydrationSlot>
      </main>
      <JsonLd data={organization} />
      {breadcrumbList && <JsonLd data={breadcrumbList} />}
      {/* Awaits, and stands in a plain element: without the slot a late footer made
          the browser throw the page's server HTML away (React #418). */}
      <HydrationSlot><PublicFooter /></HydrationSlot>
      {/* Public pages only (#1242) — never the signed-in CRM, where a pageview
          would carry a mentee's name in the URL to a third party. */}
      <AnalyticsScripts />
    </div>
    </UrlLocaleProvider>
  );
}
