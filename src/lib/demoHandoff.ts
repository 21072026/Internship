import { defaultLocale, isLocale, type Locale } from '@/i18n/config';
import { isPrefixablePath, localizePath, splitLocalePrefix } from '@/lib/localePath';

// Where a page request on the public demo really belongs (docs/DEMO.md).
//
// The demo runs the same image as the main site, so it also serves the main
// site's enquiry and sign-up forms, over a database that is wiped twice a day
// and without any mail. A request sent there is answered with "thank you" and
// is gone by the evening. Those pages therefore lead to the main site.
//
// Pure: the middleware (edge runtime) imports it.

export const MAIN_SITE_URL = 'https://interncrm.com';

const ENQUIRY_PAGES = new Set(['/signup', '/for-companies', '/for-companies/signup', '/apply-as-mentor']);

/** `path` on the main site, in the visitor's language, marked as coming from the demo. */
export function mainSiteUrl(path: string, locale: Locale | null, placement: string, search = ''): string {
  const url = new URL(locale && isPrefixablePath(path) ? localizePath(path, locale) : path, MAIN_SITE_URL);
  for (const [k, v] of new URLSearchParams(search)) url.searchParams.append(k, v);
  // A campaign that is already named stays: it is what brought the visitor.
  if (![...url.searchParams.keys()].some((k) => k.startsWith('utm_'))) {
    url.searchParams.set('utm_source', 'demo');
    url.searchParams.set('utm_medium', 'cta');
    url.searchParams.set('utm_campaign', 'demo');
    url.searchParams.set('utm_content', placement);
  }
  return url.toString();
}

/**
 * The address a demo page request is sent to, or null when the demo serves it.
 * An absolute URL is the main site; a path stays on the demo.
 */
export function demoHandoff(pathname: string, search: string, cookieLocale: string | undefined): string | null {
  const { locale: urlLocale, rest } = splitLocalePrefix(pathname);
  const path = rest.length > 1 ? rest.replace(/\/+$/, '') : rest;

  // The front door is the choice of role, not a second copy of the landing.
  if (path === '/') return `${localizePath('/demo', urlLocale ?? defaultLocale)}${search}`;

  const locale = urlLocale ?? (isLocale(cookieLocale) ? cookieLocale : null);
  if (ENQUIRY_PAGES.has(path)) return mainSiteUrl(path, locale, path.slice(1), search);
  // An invitation or a referral link made INSIDE the demo is part of trying it.
  if (path === '/auth/register') {
    const params = new URLSearchParams(search);
    if (params.has('token') || params.has('ref')) return null;
    // The page to come back to is a record of the demo; the main site has no such record.
    params.delete('callbackUrl');
    return mainSiteUrl(path, locale, 'register', params.toString());
  }
  return null;
}
