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

/** Which product the visitor is looking at: each has its own demo and its own main site. */
type World = 'INTERNSHIP' | 'MARKETING';

/** The origin named by an environment variable, or null when it names none. */
export function configuredSite(value: string | undefined): string | null {
  try {
    const url = new URL(value?.trim() ?? '');
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch {
    return null;
  }
}

/**
 * The main site of the product, or null: the marketing product's address is a
 * deployment's own (`MARKETING_SITE_URL`), never written here.
 */
function siteOf(world: World): string | null {
  return world === 'MARKETING' ? configuredSite(process.env.MARKETING_SITE_URL) : MAIN_SITE_URL;
}

const ENQUIRY_PAGES = new Set(['/signup', '/for-companies', '/for-companies/signup', '/apply-as-mentor']);
/** The marketing product asks for a demo on its landing, and has a partner application of its own. */
const MARKETING_FORMS: Record<string, string> = { '/signup': '/#demo', '/auth/register': '/#demo', '/partner': '/partner', '/partner/apply': '/partner/apply' };

/** `path` on the main site, in the visitor's language, marked as coming from the demo. */
export function mainSiteUrl(path: string, locale: Locale | null, placement: string, search = ''): string {
  return siteUrl(MAIN_SITE_URL, path, locale, placement, search);
}

/** The same for the product the visitor is looking at; null when its main site is not configured. */
export function productSiteUrl(world: World, path: string, locale: Locale | null, placement: string, search = ''): string | null {
  const site = siteOf(world);
  return site && siteUrl(site, (world === 'MARKETING' && MARKETING_FORMS[path]) || path, locale, placement, search);
}

function siteUrl(site: string, target: string, locale: Locale | null, placement: string, search: string): string {
  const [path, hash = ''] = target.split('#');
  const url = new URL(locale && isPrefixablePath(path) ? localizePath(path, locale) : path, site);
  url.hash = hash;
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
export function demoHandoff(pathname: string, search: string, cookieLocale: string | undefined, world: World = 'INTERNSHIP'): string | null {
  const { locale: urlLocale, rest } = splitLocalePrefix(pathname);
  const path = rest.length > 1 ? rest.replace(/\/+$/, '') : rest;

  // The front door is the choice of role, not a second copy of the landing.
  if (path === '/') return `${localizePath('/demo', urlLocale ?? defaultLocale)}${search}`;

  const locale = urlLocale ?? (isLocale(cookieLocale) ? cookieLocale : null);
  if (world === 'MARKETING' ? path !== '/auth/register' && path in MARKETING_FORMS : ENQUIRY_PAGES.has(path)) {
    return productSiteUrl(world, path, locale, path.slice(1), search);
  }
  // An invitation or a referral link made INSIDE the demo is part of trying it.
  if (path === '/auth/register') {
    const params = new URLSearchParams(search);
    if (params.has('token') || params.has('ref')) return null;
    // The page to come back to is a record of the demo; the main site has no such record.
    params.delete('callbackUrl');
    return productSiteUrl(world, path, locale, 'register', params.toString());
  }
  return null;
}
