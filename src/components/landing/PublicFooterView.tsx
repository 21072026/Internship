import Link from 'next/link';
import { BrandMark } from '@/components/BrandMark';
import { VersionFooter } from '@/components/VersionFooter';
import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { localizeHref } from '@/lib/localePath';
import { DemoLink } from './DemoLink';
import { GITHUB_URL } from './links';

/** What the footer needs beyond `publicNav`: short strings and facts only the server has. */
export type PublicFooterFacts = {
  /**
   * The headings of the pages the footer links to, so a link can never disagree
   * with its page. Keyed by path, not by namespace: scripts/i18n-scopes.mjs takes a
   * dotted read of a namespace's name for a use of that dictionary, and this file
   * is in every page's client graph, so the whole namespace would ship everywhere.
   */
  titles: Record<
    '/code-of-conduct' | '/contributor-terms' | '/privacy' | '/terms' | '/ai' | '/trust' | '/status' | '/accessibility',
    string
  >;
  /** The heading of /employers while a company is listed there; the page is a 404 otherwise. */
  employers: string | null;
  /** The solution pages (src/lib/solutions.ts), already in the reader's language. */
  solutions: { title: string; links: { href: string; label: string }[] };
  /** The language of the URL (#1386): the footer's own links stay in it. */
  urlLocale: Locale | null;
  productName: string;
  isMarketing: boolean;
  version: string;
  /** The public demo's address, or null where the footer does not offer it. */
  demoHref: string | null;
};

/**
 * The footer's markup, without a directive on purpose: <PublicFooter> renders it
 * on the server for every public page, and the 404 screen (a client component,
 * see src/app/not-found.tsx) renders the same one in the browser bundle it loads
 * only when a 404 is shown. It reads no dictionary, no request and no database;
 * everything arrives as props.
 */
export function PublicFooterView({ nav: n, titles, employers, solutions, urlLocale, productName, isMarketing, version, demoHref }: PublicFooterFacts & { nav: Dictionary['publicNav'] }) {
  // Destructured for the same reason as `titles`: all three are also namespaces.
  const { demo: demoLabel, imprint: imprintLabel, forCompanies: companiesLabel } = n;

  const columns = [
    {
      title: n.colProduct,
      links: [
        { href: '/features', label: n.features },
        // Internship-only destinations are left out for a marketing host
        // (#2500): the partner-company pitch, the intern project showcase, the
        // mentor application and the contributor-IP terms describe the
        // mentoring product, not a sales CRM.
        ...(isMarketing ? [] : [{ href: '/for-companies', label: companiesLabel }]),
        // The programme owner's door — the one who runs the thing and pays for it.
        ...(isMarketing ? [] : [{ href: '/signup', label: n.startProgram }]),
        // #1732 — the price is a Product answer, not a legal one, and the
        // footer is where a visitor who scrolled past the band looks for it.
        // Un-parked with the header entry now that the page exists (#1730).
        // Both hosts: the marketing price list was published 2026-10-06.
        { href: '/pricing', label: n.pricing },
        ...(isMarketing ? [] : [{ href: '/projects', label: n.showcase }]),
        ...(employers ? [{ href: '/employers', label: employers }] : []),
        // The release feed is the internship product's changelog and 404s on a
        // marketing host (#2544), so the marketing footer does not offer it.
        ...(isMarketing ? [] : [{ href: '/release-notes', label: n.whatsNew }]),
        // The demo links to itself from its own footer — hide it there.
        // `demoPlacement` is what routes this one through DemoLink below, so
        // the click is measured and the URL carries its own utm_content (#1391).
        // …and not on a marketing host either (#2501): the demo is the
        // internship demo, with mentor/mentee accounts.
        ...(demoHref ? [{ href: demoHref, label: demoLabel, external: true, demoPlacement: 'footer' as const }] : []),
      ],
    },
    solutions,
    {
      title: n.colCommunity,
      links: [
        ...(isMarketing ? [] : [{ href: '/apply-as-mentor', label: n.becomeMentor }]),
        { href: GITHUB_URL, label: n.github, external: true },
        // The code of conduct is written for the mentor–mentee relationship,
        // and the page 404s where there is no mentorship (sitemap.ts agrees).
        ...(isMarketing ? [] : [{ href: '/code-of-conduct', label: titles['/code-of-conduct'] }]),
        ...(isMarketing ? [] : [{ href: '/contributor-terms', label: titles['/contributor-terms'] }]),
      ],
    },
    {
      title: n.colLegal,
      links: [
        { href: '/privacy', label: titles['/privacy'] },
        { href: '/terms', label: titles['/terms'] },
        // Which features send text to a model, what is sent, and what we have
        // not signed yet (#2034). It sits in Legal because that is where the
        // person who needs it looks first.
        { href: '/ai', label: titles['/ai'] },
        // Who runs this deployment, and the one address a visitor can write to
        // (#1396). A site that collects registrations and enquiry forms without
        // naming its operator anywhere is the state this replaces.
        { href: '/imprint', label: imprintLabel },
        // The one URL to paste into a procurement e-mail (#2027). Labelled
        // from the page's own title for the same reason as the three above: a footer
        // link must not be able to disagree with the heading it leads to.
        { href: '/trust', label: titles['/trust'] },
        // Measured availability and the incident feed (#1604).
        { href: '/status', label: titles['/status'] },
        // The conformance statement (#2035). EN 301 549 procurement expects to
        // find it from any page, so it sits with the other legal links rather
        // than only in the feature catalogue.
        { href: '/accessibility', label: titles['/accessibility'] },
      ],
    },
  ];

  return (
    <footer
      data-testid="public-footer"
      className="no-print border-t border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:grid-cols-5">
          <div className="col-span-2 sm:col-span-3 lg:col-span-1">
            <Link href={localizeHref('/', urlLocale)} className="flex items-center gap-2 min-w-0">
              <BrandMark className="h-6 w-6 text-blue-600 flex-shrink-0" />
              <span className="font-bold text-gray-900 dark:text-gray-100 truncate">{productName}</span>
            </Link>
            <p className="mt-3 text-sm text-gray-500 dark:text-gray-400 leading-relaxed">{n.tagline}</p>
          </div>

          {columns.map((col) => (
            <div key={col.title}>
              {/* gray-500/400 rather than 400/500: the lighter pair fails
                  contrast on the dark surface at this size. */}
              <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                {col.title}
              </h2>
              {/* `break-words`: a German footer label ("Datenschutzerklärung")
                  is wider than the column at 360px and pushed the list past the
                  viewport (#2310) — the same shape as #1497 on /release-notes. */}
              <ul className="mt-3 space-y-2">
                {col.links.map((l) => (
                  <li key={l.href} className="break-words">
                    {'demoPlacement' in l && l.demoPlacement ? (
                      <DemoLink
                        href={l.href}
                        placement={l.demoPlacement}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white transition-colors"
                      >
                        {l.label}
                      </DemoLink>
                    ) : 'external' in l && l.external ? (
                      <a
                        href={l.href}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white transition-colors"
                      >
                        {l.label}
                      </a>
                    ) : (
                      <Link
                        href={localizeHref(l.href, urlLocale)}
                        className="text-sm text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white transition-colors"
                      >
                        {l.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-10 pt-6 border-t border-gray-100 dark:border-gray-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-sm text-gray-500 dark:text-gray-400">
          <p>© {new Date().getFullYear()} {productName}. {n.rights}</p>
          <VersionFooter version={version} />
        </div>
      </div>
    </footer>
  );
}
