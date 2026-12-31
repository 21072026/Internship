'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Github, Menu, X } from 'lucide-react';
import { BrandMark } from '@/components/BrandMark';
import { BetaBadge } from '@/components/BetaBadge';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { ThemeToggle } from '@/components/ThemeToggle';
import { useT, useLocale } from '@/i18n/client';
import { GITHUB_URL } from './links';
import { useProductName } from '@/lib/brandClient';
import { localizeHref, splitLocalePrefix } from '@/lib/localePath';
import type { Locale } from '@/i18n/config';
import { rememberLandingAttribution } from '@/lib/landingAttribution';

/**
 * The one header every public page wears (#1197).
 *
 * Before this, each public page carried its own: the landing had the full nav,
 * /features an icon strip, /for-companies a third variant and the legal pages
 * none at all — so the chrome changed under the visitor as they moved through
 * the site, and half the pages offered no way back other than the browser.
 *
 * Two things are deliberate:
 *   - the wordmark is *always* a link to `/`, including on `/` itself. It is
 *     the control people reach for first, and having it be inert on the home
 *     page (as it was) teaches them it is not a link anywhere;
 *   - below `lg` the nav collapses into a real disclosure menu rather than
 *     being hidden. The old header dropped "Features" and "For companies"
 *     under `sm:`/`md:`, which left phone visitors with no route to them.
 *
 * A client component on purpose: the menu needs state, and `/apply-as-mentor`
 * mounts the same chrome. Its strings live in the `publicNav` namespace, which
 * — unlike `landing` — is shipped to the browser.
 */
export function PublicHeader({
  showRegister = true,
  showSignup = false,
  showDemo = false,
  dashboardHref,
  hideInternshipLinks = false,
  urlLocale = null,
}: {
  showRegister?: boolean;
  /**
   * Self-serve tenant signup is on (#1751, SELF_SERVE_SIGNUP read by
   * PublicShell on the server): adds the "Start free" link to /signup. Cosmetic
   * — the endpoint is the control.
   */
  showSignup?: boolean;
  /** This marketing host takes demo requests (src/lib/demoForm.ts): its one call to action. */
  showDemo?: boolean;
  /** Set when the visitor is signed in — the route to their own dashboard. */
  dashboardHref?: string;
  /**
   * Set by PublicShell for a MARKETING host (#2500): drops the internship-only
   * nav entries (/for-companies, /projects, /pricing). Resolved on the server
   * because this client component cannot read the vertical itself.
   */
  hideInternshipLinks?: boolean;
  /**
   * The language of the URL this page was served on (#1386), from PublicShell:
   * on `/tr/…` the nav stays in Turkish URLs. Null on an unprefixed page.
   */
  urlLocale?: Locale | null;
}) {
  const t = useT();
  const locale = useLocale();
  const n = t.publicNav;
  // The wordmark is the product name (#2501): the request brand's (#2936), else
  // the vertical's default — the footer, tab title and signed-in shell read
  // the same source.
  const productName = useProductName();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  // Navigating with the menu open (or widening past the breakpoint that hides
  // the toggle) would otherwise leave an orphaned panel on screen.
  useEffect(() => setOpen(false), [pathname]);
  // The campaign that brought this visit, kept for an enquiry form opened later.
  useEffect(() => rememberLandingAttribution(window.location.search), []);
  useEffect(() => {
    if (!open) return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const close = () => mq.matches && setOpen(false);
    mq.addEventListener('change', close);
    // Escape is what anyone who has met a disclosure menu will reach for.
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => {
      mq.removeEventListener('change', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // One array drives both the `lg` nav bar and the mobile disclosure panel
  // below, so a link added here is reachable on a phone by construction.
  //
  // The Pricing entry is back (#1730): `/pricing` now exists, so the App Router
  // prefetch of this in-viewport <Link> resolves instead of putting a 404 in
  // the browser console. That console error is what `smoke.spec.ts` treats as a
  // failure, and it reded main's whole merge gate for 13 commits when #2284
  // shipped the three links ahead of the page (#2296 parked them). The lesson
  // worth keeping: a nav entry may only point at a route that ships in the same
  // PR — `e2e/pricing.spec.ts` now asserts the page renders, not merely that
  // clicking changed the URL, which is how the original break passed its gate.
  //
  // `/for-companies` and `/projects` are internship destinations — the partner-
  // company pitch and the intern project showcase — so a marketing host's shell
  // asks for them to be left out (#2500); the flag is resolved server-side in
  // PublicShell because this component cannot read the vertical itself.
  const links = [
    { href: '/features', label: n.features },
    ...(hideInternshipLinks ? [] : [{ href: '/for-companies', label: n.forCompanies }]),
    // On both hosts: a marketing host shows its organization's price list, or
    // "pricing on request" without one (src/lib/marketingPriceList.ts).
    { href: '/pricing', label: n.pricing },
    ...(hideInternshipLinks ? [] : [{ href: '/projects', label: n.showcase }]),
  ].map((l) => ({ ...l, href: localizeHref(l.href, urlLocale) }));

  const demoHref = localizeHref('/#demo', urlLocale);

  // Compared without the language prefix, so `/tr/features` marks Features.
  const here = splitLocalePrefix(pathname ?? '/').rest;
  const isActive = (href: string) => {
    const target = splitLocalePrefix(href).rest;
    return here === target || here.startsWith(`${target}/`);
  };

  return (
    <header
      data-testid="public-header"
      className="sticky top-0 z-30 border-b border-gray-200 bg-white/85 backdrop-blur-sm dark:border-gray-800 dark:bg-gray-900/85"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="h-16 flex items-center justify-between gap-2">
          <Link
            href={localizeHref('/', urlLocale)}
            data-testid="public-home-link"
            className="flex items-center gap-2 min-w-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <BrandMark className="h-7 w-7 text-blue-600 flex-shrink-0" />
            <span className="text-lg font-bold text-gray-900 dark:text-gray-100 truncate">{productName}</span>
            <BetaBadge className="flex-shrink-0" />
            {/* The destination hint is a CHILD, not an aria-label (#2967). An
                aria-label REPLACES the name, so the link was called
                "InternshipCRM — go to the home page" while it visibly read
                "Internship CRM beta" — WCAG 2.5.3 Label in Name, and a voice
                user saying what they could see did not reach it. As a child it
                is appended to the name instead, which keeps the visible
                wordmark inside it whatever the brand and the badge say. */}
            <span className="sr-only">{n.homeLink}</span>
          </Link>

          <nav aria-label={n.menu} className="hidden lg:flex items-center gap-6">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                aria-current={isActive(l.href) ? 'page' : undefined}
                className={`text-sm font-medium whitespace-nowrap transition-colors ${
                  isActive(l.href)
                    ? 'text-blue-600 dark:text-blue-400'
                    : 'text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white'
                }`}
              >
                {l.label}
              </Link>
            ))}
          </nav>

          <div className="flex items-center gap-2 flex-shrink-0">
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              aria-label={n.github}
              className="hidden lg:inline-flex text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white transition-colors"
            >
              <Github className="h-5 w-5" />
            </a>
            {/* Language and theme live in the menu below `lg`: the theme toggle
                carries a text label, and keeping it in the bar squeezed the
                wordmark into an ellipsis on a 375px screen. */}
            <div className="hidden lg:flex items-center gap-2">
              <LanguageSwitcher current={locale} />
              <ThemeToggle />
            </div>
            {dashboardHref ? (
              <Link
                href={dashboardHref}
                data-testid="public-dashboard-link"
                className="hidden lg:inline bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 whitespace-nowrap transition-colors"
              >
                {n.dashboard}
              </Link>
            ) : (
              <>
                <Link
                  href="/auth/signin"
                  className="hidden lg:inline text-sm font-medium text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white whitespace-nowrap transition-colors"
                >
                  {n.signIn}
                </Link>
                {showSignup && (
                  <Link
                    href={localizeHref('/signup', urlLocale)}
                    data-testid="public-nav-start-free"
                    className="hidden lg:inline text-sm font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 whitespace-nowrap transition-colors"
                  >
                    {n.startFree}
                  </Link>
                )}
                {showDemo && (
                  <Link
                    href={demoHref}
                    data-testid="public-nav-demo"
                    className="hidden lg:inline bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 whitespace-nowrap transition-colors"
                  >
                    {n.requestDemo}
                  </Link>
                )}
                {showRegister && (
                  <Link
                    href="/auth/register"
                    className="hidden lg:inline bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 whitespace-nowrap transition-colors"
                  >
                    {n.register}
                  </Link>
                )}
              </>
            )}

            <button
              type="button"
              data-testid="public-nav-toggle"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              aria-controls="public-nav-mobile"
              aria-label={open ? n.closeMenu : n.openMenu}
              className="lg:hidden inline-flex items-center justify-center h-10 w-10 rounded-lg text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800 transition-colors"
            >
              {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
      </div>

      {open && (
        <div
          id="public-nav-mobile"
          data-testid="public-nav-mobile"
          // The header is sticky, so scrolling the page never brings up the end of
          // a menu taller than the window: it scrolls itself, above the cookie notice.
          className="lg:hidden max-h-[calc(100dvh_-_4rem_-_1px_-_var(--fixed-bottom-inset,0px))] overflow-y-auto overscroll-contain border-t border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900"
        >
          <nav aria-label={n.menu} className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-col">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                aria-current={isActive(l.href) ? 'page' : undefined}
                className={`py-2.5 text-sm font-medium ${
                  isActive(l.href) ? 'text-blue-600 dark:text-blue-400' : 'text-gray-700 dark:text-gray-200'
                }`}
              >
                {l.label}
              </Link>
            ))}
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              className="py-2.5 text-sm font-medium text-gray-700 dark:text-gray-200"
            >
              {n.github}
            </a>
            <div className="mt-2 pt-3 border-t border-gray-100 dark:border-gray-800 flex flex-wrap items-center gap-3">
              {dashboardHref ? (
                <Link
                  href={dashboardHref}
                  data-testid="public-dashboard-link-mobile"
                  className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors"
                >
                  {n.dashboard}
                </Link>
              ) : (
                <>
                  <Link
                    href="/auth/signin"
                    className="text-sm font-medium text-gray-700 dark:text-gray-200"
                  >
                    {n.signIn}
                  </Link>
                  {showSignup && (
                    <Link href={localizeHref('/signup', urlLocale)} className="text-sm font-medium text-blue-600 dark:text-blue-400">
                      {n.startFree}
                    </Link>
                  )}
                  {showDemo && (
                    <Link
                      href={demoHref}
                      // The landing's own anchor changes no pathname, so the
                      // menu would stay open over the form.
                      onClick={() => setOpen(false)}
                      data-testid="public-nav-demo-mobile"
                      className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors"
                    >
                      {n.requestDemo}
                    </Link>
                  )}
                  {showRegister && (
                    <Link
                      href="/auth/register"
                      className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors"
                    >
                      {n.register}
                    </Link>
                  )}
                </>
              )}
              <span className="ml-auto flex items-center gap-2">
                <LanguageSwitcher current={locale} />
                <ThemeToggle />
              </span>
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
