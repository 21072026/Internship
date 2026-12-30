/** Request header with the page's query string, set by the middleware only. */
export const REQUEST_SEARCH_HEADER = 'x-request-search';

const SIGN_IN = '/auth/signin';

// Where a sign-in ends anyway. Naming them would pin a person to a home that is
// not theirs: a sales rep who opens /mentor belongs on /sales (#3647).
const HOMES = new Set(['/', '/admin', '/mentor', '/portal', '/company', '/source', '/affiliate', '/sales']);

/**
 * The sign-in address that brings the person back to the page they asked for,
 * for example the lead a mail pointed at. The sign-in form checks the value
 * again (sameOriginPath), and the page itself still decides who may see it.
 */
export function signInPath(pathname: string | null | undefined, search = ''): string {
  if (!pathname || !pathname.startsWith('/') || pathname.startsWith('//') || pathname.startsWith('/auth/')) return SIGN_IN;
  const params = new URLSearchParams(search);
  params.delete('_rsc'); // the router's own cache key on a client-side navigation
  const query = params.toString();
  if (!query && HOMES.has(pathname)) return SIGN_IN;
  const target = query ? `${pathname}?${query}` : pathname;
  // A longer address is not worth a header the proxy may refuse.
  return `${SIGN_IN}?callbackUrl=${encodeURIComponent(target.length > 1000 ? pathname : target)}`;
}
