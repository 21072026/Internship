// The one way the app talks HTTP (#2775). Free of React Native imports so
// `npm test` can drive it with a stubbed fetch.

/**
 * React Native's fetch has no deadline of its own: on a connection that is up
 * but passes nothing (a train, a captive portal) it waits a minute or more, and
 * the launch screen or a send button spins for all of it.
 */
export const REQUEST_TIMEOUT_MS = 20_000;

export async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Response> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: abort.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** The server says nobody is signed in, and no remembered device re-opened the session. */
export class SessionLostError extends Error {
  constructor() {
    super('session lost');
  }
}

/** The server answered, with a refusal. */
export class HttpError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

type Renew = () => Promise<{ status: 'signed-in' | 'signed-out' | 'unreachable' }>;

/** Files over a phone connection: ten megabytes in twenty seconds is not a given. */
export const FILE_TIMEOUT_MS = 120_000;

/**
 * A request that survives the end of the 12-hour session. The app stays in
 * memory for days, so the first 401 after a night is the normal case, not a
 * sign-out: `renew` asks for the session again (authClient.ts restoreSession)
 * and the request is sent once more. A 401 means nothing was done, so sending
 * a write again cannot do it twice.
 *
 * Only a server that says "signed out" ends in SessionLostError. One that cannot
 * be reached, or a 401 that stays although the session is live, is an ordinary
 * error the screen can offer to retry.
 */
export async function requestRenewing(url: string, init: RequestInit, renew: Renew, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Response> {
  let res = await fetchWithTimeout(url, init, timeoutMs);
  if (res.status === 401) {
    const { status } = await renew();
    if (status === 'signed-out') throw new SessionLostError();
    if (status === 'signed-in') res = await fetchWithTimeout(url, init, timeoutMs);
  }
  if (!res.ok) throw new HttpError(res.status);
  return res;
}

export async function requestJson<T>(url: string, init: RequestInit, renew: Renew, timeoutMs?: number): Promise<T> {
  return (await (await requestRenewing(url, init, renew, timeoutMs)).json()) as T;
}
