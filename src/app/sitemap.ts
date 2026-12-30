import type { MetadataRoute } from 'next';
import { headers } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { publicOrgWhere } from '@/lib/publicScope';
import { IS_DEMO_MODE } from '@/lib/demoMode';
import { getAllReleaseNotes } from '@/lib/releaseNotes';
import { listPublishedStories } from '@/lib/testimonials';
import { employerOrgId, hasEmployerDirectory, listPublicEmployers, listPublicRoles } from '@/lib/employerPageStore';
import { requestSiteUrl, tenantSiteUrl } from '@/lib/siteUrl';
import { hostVertical } from '@/lib/hostVertical';
import { DEFAULT_VERTICAL } from '@/lib/verticals';
import { tenantWelcomeFor } from '@/lib/tenantWelcome';
import { requestHostHeader } from '@/lib/publicHostOrg';
import { PUBLIC_ROUTES, isTenantPagePath, routeListedFor } from '@/lib/publicRoutes';
import { languageAlternates } from '@/lib/localePath';
import { locales } from '@/i18n/config';

// /sitemap.xml (#1380). Most public pages are reachable only from the footer
// (components/landing/PublicFooter.tsx), so a crawler finding them was a matter
// of luck. This is the explicit list.
//
// Dynamic for two reasons: the `<loc>`s must be absolute and the origin is a
// runtime variable (lib/siteUrl.ts), and the project/story rows below are read
// per request — a prerendered sitemap would freeze whatever was public on the
// day of the build (and `next build` has no database at all).
export const dynamic = 'force-dynamic';

/**
 * What the static entries claim as their last change.
 *
 * These pages are code, not content: the landing copy, the feature catalogue
 * and the legal texts change only when a release ships, and in this repo every
 * merge deploys. So the newest release-notes date is the honest answer — and,
 * unlike `new Date()`, it does not tell a crawler that all fifteen pages
 * changed the instant it asked.
 */
const lastShipped = (): Date => {
  const date = getAllReleaseNotes()[0]?.date;
  const parsed = date ? new Date(`${date}T00:00:00.000Z`) : null;
  return parsed && !Number.isNaN(parsed.getTime()) ? parsed : new Date();
};

/** Same page size app/stories/page.tsx asks for — see the call site below. */
const STORIES_PAGE_LIMIT = 50;

type Entry = MetadataRoute.Sitemap[number];

/**
 * One public page in all three languages (#1386): an entry per language URL
 * (`/features`, `/tr/features`, `/de/features`), each naming the other two as
 * `hreflang` alternates — the form search engines read language clusters from.
 */
function inEveryLanguage(base: string, path: string, rest: Omit<Entry, 'url' | 'alternates'>): Entry[] {
  const urls = languageAlternates(path);
  const languages = Object.fromEntries(locales.map((l) => [l, `${base}${urls[l]}`]));
  return locales.map((l) => ({ ...rest, url: `${base}${urls[l]}`, alternates: { languages } }));
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // A tenant's own domain lists what is the tenant's there. Our product pages
  // open on it too, but name our address as theirs (siteUrl.ts).
  const tenant = await tenantSiteUrl();
  const base = tenant ?? (await requestSiteUrl());
  const vertical = await hostVertical();
  const shipped = lastShipped();

  const entries: MetadataRoute.Sitemap = PUBLIC_ROUTES.filter((r) => routeListedFor(vertical, r.needs) && (!tenant || isTenantPagePath(r.path))).flatMap((r) =>
    inEveryLanguage(base, r.path, { lastModified: shipped, changeFrequency: r.changeFrequency, priority: r.priority })
  );

  // /demo exists only on the demo deployment — everywhere else it is a 404
  // (app/demo/page.tsx), and a sitemap that lists 404s is worse than a short
  // one. Note that the demo's own robots.txt closes the whole site, so this is
  // belt-and-braces rather than an invitation.
  if (!tenant && IS_DEMO_MODE && vertical === DEFAULT_VERTICAL) {
    entries.push(...inEveryLanguage(base, '/demo', { lastModified: shipped, changeFrequency: 'monthly', priority: 0.6 }));
  }

  if (tenant && (await tenantWelcomeFor(requestHostHeader(await headers())))) {
    entries.unshift(...inEveryLanguage(base, '/', { changeFrequency: 'weekly', priority: 1 }));
  }

  // The database-backed public surfaces. A sitemap must not fail the whole
  // route because the database hiccuped — the static list above is still worth
  // serving — so a query error degrades to "no dynamic entries".
  try {
    // /stories 404s while nothing is published (a deliberate honesty rule, see
    // app/stories/page.tsx), so it is listed only once there is something on
    // it. Individual stories have no URL of their own; the page is the entry.
    //
    // Asked with the SAME limit the page uses, not `1`: listPublishedStories
    // applies `take` in SQL and *then* drops rows in JS (an interview
    // scorecard has no relation, an admin-authored evaluation has no
    // participant author — neither is ever a story). With `take: 1` a single
    // such row at the top of the list answers "no stories" while the page
    // renders content, and the sitemap would silently omit a live page.
    // Mentee success stories are the internship product's (#2495).
    const stories = routeListedFor(vertical, 'mentorship') ? await listPublishedStories(STORIES_PAGE_LIMIT, await publicOrgWhere()) : [];
    if (stories.length > 0) {
      entries.push(
        ...inEveryLanguage(base, '/stories', {
          lastModified: new Date(stories[0].publishedAt),
          changeFrequency: 'monthly',
          priority: 0.7,
        })
      );
    }

    // Showcase projects. `isPublic` is the opt-in the detail page checks, and
    // ACTIVE keeps drafts, cancelled and archived work out of the index even
    // though their pages would render.
    const projects = !routeListedFor(vertical, 'projects') ? [] : await prisma.project.findMany({
      where: { isPublic: true, status: 'ACTIVE', ...(await publicOrgWhere()) },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, updatedAt: true },
    });
    for (const p of projects) {
      entries.push(
        ...inEveryLanguage(base, `/projects/${p.id}`, { lastModified: p.updatedAt, changeFrequency: 'monthly', priority: 0.5 })
      );
    }

    // Employers that published their own page (#1867). It was reachable only
    // from a role on the signed-in job board, so nobody could find it.
    const employerOrg = await employerOrgId(await headers());
    if (await hasEmployerDirectory(employerOrg)) entries.push(...inEveryLanguage(base, '/employers', { changeFrequency: 'daily', priority: 0.7 }));
    for (const c of employerOrg ? await listPublicEmployers(employerOrg) : []) {
      entries.push(
        ...inEveryLanguage(base, `/employers/${c.slug}`, { lastModified: c.updatedAt, changeFrequency: 'weekly', priority: 0.5 })
      );
    }
    for (const role of employerOrg ? await listPublicRoles(employerOrg) : []) {
      entries.push(...inEveryLanguage(base, role.path, { lastModified: role.updatedAt, changeFrequency: 'weekly', priority: 0.6 }));
    }
  } catch {
    // ignore — serve the static routes rather than a 500
  }

  return entries;
}
