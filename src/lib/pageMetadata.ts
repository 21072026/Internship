import type { Metadata } from 'next';
import { getServerDictionary, resolveRequestVertical, urlLocale } from '@/i18n/server';
import type { Dictionary } from '@/i18n/dictionaries';
import { headers } from 'next/headers';
import { defaultLocale, isLocale, type Locale } from '@/i18n/config';
import { requestProductName } from '@/lib/hostBrand';
import { LOCALE_HEADER, LOCALE_PATH_HEADER, isPrefixablePath, languageAlternates, localizeHref, localizePath } from '@/lib/localePath';

// Every public page's own tab title and search snippet, in the reader's
// language (#1376). Before this the whole site carried the root layout's one
// English title and description, so /features, /privacy and /projects were
// indistinguishable in a search result and a Turkish page wore an English tab.
//
// The TITLE is the page's own H1 string wherever it has one, read from the
// same dictionary key the H1 renders, so the tab and the heading cannot drift;
// `seo` only holds what a page has nowhere else. The product name is NOT added
// here: the root layout's title template appends it for the request's vertical
// (#2498), which is why a page must never build "X — Internship CRM" itself.

export type PageCopy = { title: string; description?: string };

const OG_LOCALE: Record<Locale, string> = { en: 'en_US', tr: 'tr_TR', de: 'de_DE' };

/**
 * The share-card half (#1378): what LinkedIn, WhatsApp, Slack and X show for
 * a link. Built from the same copy as the tab title, so a shared link reads
 * like the page. `card` is the image route to show: the root card
 * (src/app/opengraph-image/route.ts) unless the page has one of its own. Cards
 * are route handlers, never Next's `opengraph-image.tsx` file convention: a
 * file-based card overrides what is named here, so it could not follow the
 * page's language, and it is advertised even on the page's 404 (#3059).
 * `metadataBase` makes the URL absolute.
 */
export const DEFAULT_CARD = '/opengraph-image';

/**
 * The page's canonical URL and, for a public page, its other languages (#1386).
 *
 * The path comes from the middleware's `x-locale-path` header, not from
 * Next's `./`: `/tr/features` is REWRITTEN to `/features`, and `./` resolves
 * against the rewritten path, so every Turkish page would name the English one
 * as its canonical and vanish from the index. A public page's canonical is its
 * URL in the language it is being served in; each language names the other two
 * (`hreflang`), plus `x-default` → the unprefixed URL. Anything else (the
 * signed-in app, which is `noindex` anyway, or a request the middleware did not
 * see) keeps the old `./`. Relative paths: `metadataBase` makes them absolute
 * on the host that served the page.
 */
export async function pageAlternates(): Promise<{ canonical: string; languages?: Record<string, string> }> {
  let path: string | null = null;
  let urlLocale: Locale = defaultLocale;
  try {
    const h = await headers();
    path = h.get(LOCALE_PATH_HEADER);
    const l = h.get(LOCALE_HEADER);
    if (isLocale(l)) urlLocale = l;
  } catch {
    // outside a request
  }
  if (!path || !isPrefixablePath(path)) return { canonical: './' };
  return {
    canonical: localizePath(path, urlLocale),
    languages: { ...languageAlternates(path), 'x-default': path },
  };
}

export async function socialMetadata(
  copy: PageCopy,
  card: string = DEFAULT_CARD
): Promise<Pick<Metadata, 'openGraph' | 'twitter'>> {
  const [{ locale }, vertical, lang] = await Promise.all([getServerDictionary(), resolveRequestVertical(), urlLocale()]);
  // `/de/features` names `/de/features/opengraph-image`: without the prefix a
  // German link was shared with an English picture.
  const image = localizeHref(card, lang);
  return {
    openGraph: {
      type: 'website',
      siteName: await requestProductName(vertical),
      locale: OG_LOCALE[locale],
      // og:url = the canonical URL (root layout): this page on the host that
      // served it, in the language it was served in, without the query string.
      url: (await pageAlternates()).canonical,
      title: copy.title,
      ...(copy.description ? { description: copy.description } : {}),
      images: [{ url: image, width: 1200, height: 630 }],
    },
    twitter: {
      card: 'summary_large_image',
      title: copy.title,
      ...(copy.description ? { description: copy.description } : {}),
      images: [image],
    },
  };
}

/**
 * Metadata for a public page, picked from the active locale's dictionary.
 * `card`: the page's own `opengraph-image` route, when it has one.
 */
export async function pageMetadata(pick: (t: Dictionary) => PageCopy, card?: string): Promise<Metadata> {
  const { t } = await getServerDictionary();
  const copy = pick(t);
  return {
    title: copy.title,
    ...(copy.description ? { description: copy.description } : {}),
    ...(await socialMetadata(copy, card)),
  };
}

/**
 * The signed-in areas (#1376). robots.txt already disallows their prefixes,
 * but a disallowed URL can still be indexed from a link — only a `noindex` on
 * the page itself keeps it out of the results, so every protected segment's
 * layout carries this too.
 */
export const NO_INDEX: Metadata = { robots: { index: false, follow: false } };
