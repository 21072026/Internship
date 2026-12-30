// The networked half of the app's sign-in (#2775); the rules live in
// authProtocol.ts. Every call goes to ONE origin — the chosen product's host —
// and relies on the OS cookie jar: React Native's fetch stores Set-Cookie there,
// and the in-app web view reads the same jar (Android: always; iOS:
// `sharedCookiesEnabled`), so a web screen opens already signed in.
//
// Native fetch sends no Origin header, which the server's cross-site write gate
// (src/lib/writeOrigin.ts) treats as a non-browser client — the same as curl.

import {
  callbackBody,
  classifySignInError,
  errorFromCallbackUrl,
  sessionUserFrom,
  type SessionUser,
  type SignInErrorCode,
} from './authProtocol.ts';
import { fetchWithTimeout } from './http.ts';

const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };

async function csrfToken(origin: string): Promise<string> {
  const res = await fetchWithTimeout(`${origin}/api/auth/csrf`, { credentials: 'include' });
  const body = (await res.json()) as { csrfToken?: string };
  if (!body.csrfToken) throw new Error('csrf');
  return body.csrfToken;
}

/** POST /api/auth/callback/<provider>, the way next-auth/react's signIn() does. */
async function callback(origin: string, provider: string, fields: Record<string, string>): Promise<string | null> {
  const token = await csrfToken(origin);
  const res = await fetchWithTimeout(`${origin}/api/auth/callback/${provider}`, {
    method: 'POST',
    headers: FORM,
    credentials: 'include',
    body: callbackBody(fields, token, `${origin}/`),
  });
  const body = (await res.json().catch(() => ({}))) as { url?: unknown };
  return errorFromCallbackUrl(body.url);
}

/**
 * What asking the server about the session can tell us. "The server says there
 * is no session" and "nobody answered" are different facts: only the first may
 * ever show the sign-in form. A phone in a tunnel, or a deploy answering 502 for
 * a few seconds, is `unreachable`.
 */
export type SessionOutcome =
  | { status: 'signed-in'; user: SessionUser }
  | { status: 'signed-out' }
  | { status: 'unreachable' };

const SIGNED_OUT: SessionOutcome = { status: 'signed-out' };
const UNREACHABLE: SessionOutcome = { status: 'unreachable' };

export async function getSession(origin: string): Promise<SessionOutcome> {
  try {
    const res = await fetchWithTimeout(`${origin}/api/auth/session`, { credentials: 'include' });
    if (!res.ok) return UNREACHABLE;
    // A captive portal answers 200 with its own HTML: json() throws, and that is
    // "nobody answered", not "signed out".
    const user = sessionUserFrom(await res.json());
    return user ? { status: 'signed-in', user } : SIGNED_OUT;
  } catch {
    return UNREACHABLE;
  }
}

export type SignInResult = { ok: true; user: SessionUser } | { ok: false; error: SignInErrorCode | 'NETWORK' };

export async function signInWithPassword(
  origin: string,
  input: { email: string; password: string; totp?: string; remember: boolean },
): Promise<SignInResult> {
  try {
    const error = await callback(origin, 'credentials', {
      email: input.email,
      password: input.password,
      totp: input.totp ?? '',
    });
    if (error) return { ok: false, error: classifySignInError(error) };
    const session = await getSession(origin);
    if (session.status === 'unreachable') return { ok: false, error: 'NETWORK' };
    if (session.status === 'signed-out') return { ok: false, error: 'INVALID' };
    // Same order as the web sign-in page: a provider cannot set the remember-me
    // cookie, so the device is enrolled by a separate call that the session the
    // password (and TOTP) just earned authorises (docs/remember-me.md).
    if (input.remember) {
      await fetchWithTimeout(`${origin}/api/auth/remember`, { method: 'POST', credentials: 'include' }).catch(() => {});
    }
    return { ok: true, user: session.user };
  } catch {
    return { ok: false, error: 'NETWORK' };
  }
}

/**
 * Re-open a session from the remembered device, as /auth/resume does: trade the
 * remember-me cookie for a single-use grant, then the grant for a session
 * through the `remember` provider. `signed-out` only when the server says so:
 * 204 (this phone was never remembered) or 401 (expired, revoked, SSO enforced).
 * A 429 or a 5xx leaves the remembered device as it was, to be asked again.
 */
export async function resumeSession(origin: string): Promise<SessionOutcome> {
  try {
    const res = await fetchWithTimeout(`${origin}/api/auth/remember/refresh`, { method: 'POST', credentials: 'include' });
    if (res.status === 204 || res.status === 401) return SIGNED_OUT;
    if (res.status !== 200) return UNREACHABLE;
    const { grant } = (await res.json()) as { grant?: string };
    if (!grant) return SIGNED_OUT;
    const error = await callback(origin, 'remember', { grant });
    if (error) return SIGNED_OUT;
    return await getSession(origin);
  } catch {
    return UNREACHABLE;
  }
}

const restoring = new Map<string, Promise<SessionOutcome>>();

/**
 * The live session of a host, or the one its remembered device re-opens. Used
 * at launch and whenever a request finds the 12-hour session has run out while
 * the app was open. One attempt per host at a time: several screens notice an
 * expired session within the same second, and each attempt would rotate the
 * remembered device again.
 */
export function restoreSession(origin: string): Promise<SessionOutcome> {
  const running = restoring.get(origin);
  if (running) return running;
  const attempt = (async () => {
    const live = await getSession(origin);
    return live.status === 'signed-out' ? await resumeSession(origin) : live;
  })().finally(() => restoring.delete(origin));
  restoring.set(origin, attempt);
  return attempt;
}

/**
 * Sign out the way signOutEverywhere() does (src/lib/signOutClient.ts): revoke
 * the remembered device FIRST, or the next launch would sign straight back in,
 * then end the session. Best-effort — a sign-out never refuses to happen.
 */
export async function signOut(origin: string): Promise<void> {
  await fetchWithTimeout(`${origin}/api/auth/remember`, { method: 'DELETE', credentials: 'include' }).catch(() => {});
  try {
    const token = await csrfToken(origin);
    await fetchWithTimeout(`${origin}/api/auth/signout`, {
      method: 'POST',
      headers: FORM,
      credentials: 'include',
      body: callbackBody({}, token, `${origin}/`),
    });
  } catch {
    // Offline: the session cookie expires on its own (12h) and the device is revoked.
  }
}
