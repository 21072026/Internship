import { signIn } from 'next-auth/react';
import { AUTH_SERVICE_UNAVAILABLE } from '@/lib/authErrors';
import { NO_CONNECTION, sendRequest } from '@/lib/sendRequest';

/** The browser keeps no cookies for this site, so no sign-in can succeed. */
export const COOKIES_REFUSED = 'COOKIES_REFUSED';

export interface SignInOutcome {
  /** A code of `authErrors.ts`, `NO_CONNECTION`, `COOKIES_REFUSED`, or null when the session exists. */
  error: string | null;
}

/**
 * NextAuth's `signIn(…, { redirect: false })`, answering when the network does not.
 *
 * `signIn()` first asks for the provider list, and when that request fails it leaves
 * the page for `/api/auth/error` and resolves with nothing, which read as a success.
 * When the sign-in request itself is lost it throws, and the button kept spinning.
 * Here both are an outcome with an error, so the form stays and says why.
 */
export async function trySignIn(provider: string, values: Record<string, string>): Promise<SignInOutcome> {
  const reachable = await sendRequest('/api/auth/providers', { cache: 'no-store' });
  if (!reachable.ok) {
    const body = await reachable.json().catch(() => null);
    return { error: body?.code === NO_CONNECTION ? NO_CONNECTION : AUTH_SERVICE_UNAVAILABLE };
  }
  try {
    const result = await signIn(provider, { ...values, redirect: false });
    // The CSRF cookie did not come back: NextAuth calls that a success and names its own sign-in page.
    if (result?.url?.includes('csrf=true')) return { error: COOKIES_REFUSED };
    // Nothing back means it is leaving for its own error page.
    return { error: result ? result.error : AUTH_SERVICE_UNAVAILABLE };
  } catch (err) {
    // A lost request is a TypeError; an answer that is not JSON is a proxy's error page.
    return { error: err instanceof TypeError ? NO_CONNECTION : AUTH_SERVICE_UNAVAILABLE };
  }
}

/**
 * The signed-in user, once the browser has applied the cookie the sign-in just set:
 * Safari and other strict-cookie browsers may lag, so the session is asked for a few
 * times. A request that is lost counts as "not yet".
 */
export async function settledUser(ready: (user: { role?: string; email?: string }) => boolean = (u) => Boolean(u.role)) {
  let user: { role?: string; email?: string } | undefined;
  for (let i = 0; i < 6; i++) {
    const session = await fetch('/api/auth/session', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
    user = session?.user ?? undefined;
    if (user && ready(user)) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  return user;
}
