import 'server-only';
import { headers } from 'next/headers';
import { LOCALE_PATH_HEADER } from '@/lib/localePath';
import { REQUEST_SEARCH_HEADER, signInPath } from '@/lib/signInPath';

/**
 * `redirect(await signInHere())` for a page or layout that needs a session: the
 * sign-in page, with this request's own address as the way back. A layout knows
 * neither path nor query by itself; the middleware passes both on.
 */
export async function signInHere(): Promise<string> {
  const h = await headers();
  return signInPath(h.get(LOCALE_PATH_HEADER), h.get(REQUEST_SEARCH_HEADER) ?? '');
}
