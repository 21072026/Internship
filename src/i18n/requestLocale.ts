import { cookies, headers } from 'next/headers';
import { isLocale, LOCALE_COOKIE, locales, type Locale } from './config';
import { pickAcceptLanguage } from './acceptLanguage';
import { VISITED_LOCALE_HEADER } from '@/lib/localePath';

/**
 * Steps 3 and 4 of `getLocale()` (./server.ts): the language URL this visit came
 * through (the middleware hands it over), then the request's Accept-Language.
 * `headers()` is the incoming request, so this is free: no session, no query.
 * Null when neither says one of our languages.
 */
export async function visitLocale(): Promise<Locale | null> {
  try {
    const h = await headers();
    const visited = h.get(VISITED_LOCALE_HEADER);
    return isLocale(visited) ? visited : pickAcceptLanguage(h.get('accept-language'), locales);
  } catch {
    // Outside a request (a script, a cron render): there is no browser.
    return null;
  }
}

/** The language somebody without a saved preference reads this app in. */
export async function readerLocale(): Promise<Locale | null> {
  try {
    const chosen = (await cookies()).get(LOCALE_COOKIE)?.value;
    if (isLocale(chosen)) return chosen;
  } catch {
    return null;
  }
  return visitLocale();
}
