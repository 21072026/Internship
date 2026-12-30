import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { requestSession } from '@/lib/requestSession';
import { prisma } from '@/lib/prisma';
import { hasSessionCookie } from '@/lib/sessionCookie';
import { defaultLocale, isLocale, LOCALE_COOKIE, locales, type Locale } from './config';
import { pickAcceptLanguage } from './acceptLanguage';
import { LOCALE_HEADER, VISITED_LOCALE_HEADER } from '@/lib/localePath';
import { getDictionary } from './dictionaries';
import { applyVerticalOverlay } from './verticalOverlays';
import { DEFAULT_VERTICAL, toVerticalKey, type VerticalKey } from '@/lib/verticals';
import { hostVertical } from '@/lib/hostVertical';
import { hostBrand, productNameIn, requestProductName } from '@/lib/hostBrand';
import { applyTerminologyMemo } from '@/lib/terminology';
import { terminologyFor } from '@/lib/terminology.server';
import { settingsOrgOfRow } from '@/lib/settingsOrg';

// Read the active locale, in this order (#1384, #1386):
//   0. the language of the URL — `/tr/…` and `/de/…` are rewritten by
//      src/middleware.ts, which passes the prefix on as the `x-locale` request
//      header (the middleware strips any inbound copy, so a client cannot set
//      it). A language URL is a promise: a shared Turkish link opens in Turkish
//      whatever cookie the reader has;
//   1. the explicit cookie the language switcher sets — a choice always wins;
//   2. the signed-in user's saved preference — also their own decision;
//   3. on a page without a language URL (sign-in, registration, a form): the
//      language of the `/tr/…` or `/de/…` page the visitor came through. A
//      Turkish ad read on a German browser must not end in a German sign-up;
//   4. the browser's Accept-Language — what the visitor reads, before they
//      have said anything (a Turkish ad opened in English was the bug);
//   5. the default.
// Nothing here writes the cookie: step 4 is re-read on every request, and the
// cookie stays the record of an explicit choice. Any failure degrades to the
// next step.
//
// CACHING: one URL now answers in several languages. That is safe only because
// every page is served `Cache-Control: private, no-store` (Next's default for
// these dynamic routes), so no shared cache ever stores one visitor's language
// for the next. A `Vary: Accept-Language` cannot be added from the app on Next
// 15.5 — its app-page handler `setHeader('Vary', …)`s over both a middleware
// value and a next.config `headers()` value (verified against `next start`).
// e2e/accept-language.spec.ts pins the no-store; if pages ever become publicly
// cacheable, add the Vary at the proxy (Caddy `header +Vary Accept-Language`).
//
// One answer per render: the layout, its metadata, every <I18nScope> and every
// server component ask, and each used to read the signed-in user's row again
// (nine times on /mentor). React's cache() is request-scoped and a pass-through
// outside a render, so a route handler reads what it always read.
export const getLocale = cache(async (): Promise<Locale> => {
  const fromUrl = await urlLocale();
  if (fromUrl) return fromUrl;

  const store = await cookies();
  const v = store.get(LOCALE_COOKIE)?.value;
  if (isLocale(v)) return v;

  // A signed-out visitor has no saved preference to fall back to, so the session
  // decode and the query behind it would both come back empty. Every public page
  // goes through here, so that is a round trip per view for nothing (#1197).
  // The header read below costs neither.
  if (!(await hasSessionCookie())) return browserLocale();

  try {
    const session = await requestSession();
    if (session?.user?.id) {
      const user = await prisma.user.findUnique({
        where: { id: session.user.id },
        select: { preferredLanguage: true },
      });
      if (user && isLocale(user.preferredLanguage ?? undefined)) {
        return user.preferredLanguage as Locale;
      }
    }
  } catch {
    // ignore — fall through to the browser's languages
  }
  return browserLocale();
});

// Step 0: the URL's language prefix, as the middleware handed it over. Null
// outside a request (a script, a cron render) and on every unprefixed URL.
// Exported for the public chrome, which keeps its links in the URL's language.
export async function urlLocale(): Promise<Locale | null> {
  try {
    const v = (await headers()).get(LOCALE_HEADER);
    return isLocale(v) ? v : null;
  } catch {
    return null;
  }
}

// Steps 3 to 5: the language URL this visit came through (the middleware hands it
// over), the request's Accept-Language, or the default. `headers()` is the
// incoming request, so this is free — no session, no query.
async function browserLocale(): Promise<Locale> {
  try {
    const visited = (await headers()).get(VISITED_LOCALE_HEADER);
    if (isLocale(visited)) return visited;
    return pickAcceptLanguage((await headers()).get('accept-language'), locales) ?? defaultLocale;
  } catch {
    // Outside a request (a script, a cron render): there is no browser.
    return defaultLocale;
  }
}

// The signed-in user's tenant vertical, or the HOST's product for a signed-out
// visitor (and any failure). One indexed lookup, and only when a session cookie
// is present — a public view resolves from the host with no query, so the
// overlay layer costs the live single-tenant product nothing (#1197).
//
// WORLDS (#2590) — why the two branches below can never disagree. The rule is
// "the URL you signed in on decides the product": one person can hold an account
// in each world, and the host says which. The session callback in
// src/lib/auth.ts enforces that on EVERY request — a session whose organization's
// vertical differs from the host it is presented on is returned as null. So by
// the time `getServerSession()` below yields a user, that user's org vertical IS
// the host's vertical (the guard is recomputed from the org's CURRENT vertical on
// every request, so an organization moved to the other product stops matching at
// once; its only blind spot is a request with no host to read, where it fails
// open). A mismatched session falls through to the `!session?.user?.id` branch
// and the copy follows the host, exactly like a signed-out visitor's. So the
// lookup still reads the org's vertical — the org, not the host, is the source
// of truth for a signed-in person, and it keeps the overlay right where no host
// header exists (a cron render, a script) — and the host never has to be
// re-asked here.
//
// Wrapped in React's per-request cache() (#2492): the root layout asks for the
// vertical from generateMetadata, generateViewport and its body, and PublicShell
// and the footer ask again — one session decode + one Prisma lookup per request,
// not five.
export const resolveRequestVertical = cache(async (): Promise<VerticalKey> => (await resolveRequestOrg()).vertical);

// The same lookup, with the org the signed-in person's settings live in (null
// when signed out or on any failure) — what the terminology layer (#1629)
// reads its setting for. One cache() entry, so asking for both is one query.
export const resolveRequestOrg = cache(async (): Promise<{ vertical: VerticalKey; orgId: string | null }> => {
  // Signed OUT (a public page — the landing, /apply, /for-companies): the only
  // signal is the request host, so two urls serve two products' copy from one
  // deployment (#2355). No query.
  if (!(await hasSessionCookie())) return { vertical: await hostVertical(), orgId: null };
  try {
    const session = await requestSession();
    // No VALID identity (a stale/expired/revoked cookie decodes to no user) is
    // still "signed out" for this purpose, so the vertical is a host signal —
    // otherwise a marketing-host visitor with a leftover cookie sees the
    // internship landing (#2355 review).
    if (!session?.user?.id) return { vertical: await hostVertical(), orgId: null };
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { orgId: true, org: { select: { vertical: true } } },
    });
    // An org-less account's settings live in the default org (#2628), which
    // is also where /api/admin/terminology writes for it.
    return { vertical: toVerticalKey(user?.org?.vertical), orgId: user ? await settingsOrgOfRow(user.orgId) : null };
  } catch {
    // A transient session/DB error is not a reason to override the host's
    // product with the default one; fall back to the host signal.
    return { vertical: await hostVertical(), orgId: null };
  }
});

// The org's stored terminology, read once per request: a page asks for its
// dictionary from the layout, the page and several server components, and a
// render outside a request scope has no settings memo of its own.
const requestTerminology = cache(async () => {
  const { vertical, orgId } = await resolveRequestOrg();
  // The programme layer (#3400) only matters where a terminology is read at all.
  const programId = orgId && vertical === DEFAULT_VERTICAL ? await requestProgramId(orgId) : null;
  return terminologyFor(vertical, { orgId, programId });
});

// The programme the signed-in person's pages belong to (#3400), for the
// terminology's programme layer — derived from the DATABASE, never from the
// request (a query string or a header would let anyone pick a vocabulary).
//   * MENTEE: the programme (cohort) of their active mentorship — one at most
//     (the one-active-mentor invariant, #419).
//   * MENTOR: the programme all their active mentorships share; a mentor in two
//     programmes reads the org's words, since no single programme is "theirs".
//   * everyone else (admins, companies): none here — an admin's programme pages
//     bind theirs through <ProgramTerminologyScope> (src/i18n/programScope.tsx).
// One indexed query, only for a signed-in person of an INTERNSHIP org.
const requestProgramId = cache(async (orgId: string): Promise<string | null> => {
  try {
    const session = await requestSession();
    const role = session?.user?.role;
    if (!session?.user?.id || (role !== 'MENTEE' && role !== 'MENTOR')) return null;
    const rows = await prisma.mentorshipRelation.findMany({
      where: {
        status: 'ACTIVE',
        ...(role === 'MENTEE' ? { menteeId: session.user.id } : { mentorId: session.user.id }),
        orgId,
      },
      select: { cohortId: true },
      take: 50,
    });
    // A relation outside any programme counts as "no programme": a mentor with
    // one pair in a programme and one outside it reads the org's words.
    const ids = new Set(rows.map((r) => r.cohortId));
    return ids.size === 1 ? ([...ids][0] ?? null) : null;
  } catch {
    return null;
  }
});

// The full dictionary a signed-in page renders: the base translation, the
// request's vertical overlay with `{product}` filled (#2936), then the org's
// stored terminology (#1629, src/lib/terminology.ts) — nothing stored, nothing
// walked, the overlaid object itself. The root layout builds the client payload
// from this same call, so server render and browser agree.
export async function requestDictionary(locale: Locale) {
  const { vertical, product, overlaid } = await overlaidDictionary(locale);
  const terms = await requestTerminology();
  return { product, t: applyTerminologyMemo(`${vertical}\u0000${product}`, overlaid, locale, terms) };
}

// The request's dictionary BEFORE any terminology: base + vertical overlay with
// `{product}` filled. A programme's vocabulary (#3400, src/i18n/programScope.tsx)
// replaces the org's rather than stacking on it — the settings chain — so it is
// applied over this, not over requestDictionary()'s result.
export async function overlaidDictionary(locale: Locale) {
  const { vertical } = await resolveRequestOrg();
  const product = await requestProductName(vertical);
  return { vertical, product, overlaid: applyVerticalOverlay(getDictionary(locale), locale, vertical, { product }) };
}

// The page's dictionary: the base translation with the request's vertical
// overlay, the overlay's `{product}` filled with the product name this page
// prints (#2936) — the request brand's (the signed-in person's organization,
// else the host's), never another vertical's. `product` is returned too, for a
// base string that carries the same token (the landing FAQ, wrongWorld, …).
// The org's terminology rides along through requestDictionary().
export async function getServerDictionary() {
  const locale = await getLocale();
  return { locale, ...(await requestDictionary(locale)) };
}

// A share card's dictionary (src/lib/ogCard.tsx, the profile card): the same
// overlay, but `{product}` is filled from the HOST's brand only. A card image
// goes out publicly cacheable under one URL for every viewer, so it must never
// carry the signed-in viewer's own organization name — only what a cookieless
// scraper of that host would get.
export async function getCardDictionary() {
  const locale = await getLocale();
  const vertical = await resolveRequestVertical();
  const product = productNameIn(await hostBrand(), vertical);
  return { locale, product, t: applyVerticalOverlay(getDictionary(locale), locale, vertical, { product }) };
}
