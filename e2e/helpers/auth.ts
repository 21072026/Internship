import type { APIRequestContext, Page } from '@playwright/test';
import { E2E_MARKETING_HOST } from './marketingHost';

/**
 * Sign in through the UI and wait until the post-login redirect chain has
 * actually settled.
 *
 * WHY THIS EXISTS: `page.waitForURL()` resolves the moment the URL matches, which
 * can be *before* the sign-in page's push to the role landing page has finished
 * committing. A deep-link `page.goto()` issued in that window is aborted by
 * Playwright with:
 *
 *   page.goto: Navigation to "/admin/organizations" is interrupted by
 *   another navigation to "/admin"
 *
 * That killed admin-organizations, company-shortlist and message-attachments in
 * the scheduled full run.
 *
 * Used to wait for `networkidle` here, but the app never actually goes
 * network-idle on these pages: `TimezoneSync` fires a one-off
 * `POST /api/profile/timezone` on every authenticated mount, and the sidebar's
 * `<Link>`s prefetch every route in the nav. Under CI's single-core runner that
 * burst of concurrent requests can take a request past Playwright's 30s
 * `networkidle` budget even though the page itself has long finished rendering
 * (#1081) — `instant-meeting`, `pii-access-lifecycle`, `project-team-and-goals`
 * and `upcoming-meeting` all hung on exactly this. The account menu button is
 * in the shared shell on every authenticated role page, so waiting for it is a
 * deterministic "the landing page has actually mounted" signal that doesn't
 * depend on background requests ever going quiet.
 */
export async function signInAndSettle(page: Page, email: string, password: string, landing: string) {
  // The switch-user race (the same one `signInAsFreshUser` documents below):
  // a spec that signs a second person in after `clearCookies()` leaves the
  // previous page alive, its `/api/auth/session` poll re-issues the OLD session
  // cookie, and `/auth/signin` then redirects to the previous user's dashboard
  // while this helper is still typing — the fill lands nowhere and
  // `waitForURL(landing)` times out (decision-window, contract-end and ~30 other
  // specs do exactly this). So tear the old page down first, drop the session
  // cookie only once it can no longer be re-issued, and submit the form that
  // holds the password field rather than whatever `button[type="submit"]` is on
  // the page. Two cheap navigations — no network-idle wait, which SSE pages
  // never reach.
  await leaveForBlank(page);
  await page.context().clearCookies({ name: /next-auth\.session-token/ });
  await page.goto('/auth/signin');
  const form = page.locator('form', { has: page.locator('input[type="password"]') });
  await form.locator('input[type="email"], input[name="email"]').fill(email);
  await form.locator('input[type="password"]').fill(password);
  await form.locator('button[type="submit"]').click();
  await page.waitForURL((u) => u.pathname.startsWith(landing), { timeout: 20_000 });
  // Attached, not visible: on a phone the button lives in the closed drawer, which
  // is really hidden there (it used to be only shifted off-screen).
  await page.getByTestId('account-menu-button').waitFor({ state: 'attached', timeout: 20_000 });
  // The landing page is reached by a redirect, not by `gotoSettled`, so the
  // streamed-Suspense window applies to it too: /portal's segment sat in the
  // document twice and the first testid assertion threw a strict-mode
  // violation (#3059 — journey-outcome, upcoming-meetings-card).
  await settleStreamedSuspense(page);
}

/**
 * Sign in as a *different* user than the one currently signed in.
 *
 * WHY THIS EXISTS: `clearCookies()` immediately before `goto('/auth/signin')`
 * is not enough. The page we are leaving keeps talking to
 * `/api/auth/session`, and NextAuth re-issues the session cookie on those
 * responses — one landing just after the clear puts the old session straight
 * back. `/auth/signin` then sees `status === 'authenticated'` and
 * `router.replace()`s to the *previous* user's dashboard while the test is
 * still typing into the form, so `page.click('button[type="submit"]')`
 * re-resolves against that dashboard. In the scheduled run it settled on the
 * mentee portal's disabled "Add goal" button and retried it until the action
 * timeout (meeting-requests, #965 follow-up).
 *
 * Two guards: going to `about:blank` first tears the old page (and its
 * requests) down *before* the session cookie is dropped, and the submit button
 * is looked up inside the sign-in form itself, so a stray redirect fails
 * loudly instead of clicking something unrelated on another page.
 *
 * Only the NextAuth session cookie is cleared — a blanket `clearCookies()`
 * would also drop the cookie-consent state seeded via `storageState`, bringing
 * the consent banner back over the form.
 */
export async function signInAsFreshUser(page: Page, email: string, password: string, landing: string) {
  await submitSignInForm(page, email, password);
  await page.waitForURL((u) => u.pathname.startsWith(landing), { timeout: 20_000 });
}

/**
 * The guards of `signInAsFreshUser` without the landing wait, for accounts that
 * are *supposed* to stay on `/auth/signin` after submitting — a 2FA-enabled user
 * gets the authenticator field instead of a redirect.
 *
 * Everything in the doc comment above applies here; the landing wait is the only
 * difference. Rolling this by hand is what made two-factor.spec.ts flaky: with a
 * blanket `clearCookies()` and an unscoped `button[type="submit"]`, a submit
 * issued before `/auth/signin` had rendered resolved against the *previous*
 * page and sat on its disabled "Add note" button until the action timeout.
 *
 * The session teardown is deliberately belt-and-braces. `/auth/signin` signs in
 * by polling `/api/auth/session` and then doing a full-page
 * `window.location.assign(roleHome)`, so `waitForURL()` returns while the old
 * page is still reading the session — and a read landing after `clearCookies()`
 * re-issues the cookie. `/auth/signin` then sees `authenticated` and
 * `router.replace()`s to the dashboard, leaving no form to fill: the failure is
 * a timeout on the password input, with no obvious culprit on screen. So: let
 * the outgoing page go quiet first, and if the form still isn't there, drop the
 * cookie again and reload once.
 */
export async function submitSignInForm(page: Page, email: string, password: string) {
  const form = page.locator('form', { has: page.locator('input[type="password"]') });

  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
  await dropSessionAndOpenSignIn(page);
  if (!(await form.isVisible().catch(() => false))) {
    await dropSessionAndOpenSignIn(page);
  }

  await form.locator('input[type="email"], input[name="email"]').fill(email);
  await form.locator('input[type="password"]').fill(password);
  await form.locator('button[type="submit"]').click();
}

/** Leave the current page for about:blank, so nothing on it can still write a cookie. */
async function leaveForBlank(page: Page) {
  // The previous sign-in's own redirect (e.g. to /mentor) can still be in
  // flight here and win the race against about:blank (#2625). Let it land,
  // then leave — the session is dropped by the caller either way.
  try {
    await page.goto('about:blank');
  } catch (error) {
    if (!/interrupted by another navigation/i.test(String(error))) throw error;
    await page.waitForLoadState('load').catch(() => {});
    await page.goto('about:blank');
  }
}

async function dropSessionAndOpenSignIn(page: Page) {
  await leaveForBlank(page);
  await page.context().clearCookies({ name: /next-auth\.session-token/ });
  await page.goto('/auth/signin');
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
}

/**
 * `page.goto()` that tolerates losing a race with an in-flight client-side
 * navigation. `signInAndSettle` should make this unnecessary, but the redirect
 * is driven by React state we don't control, so retrying once is cheaper than a
 * flaky scheduled run. Only the specific "interrupted" error is retried —
 * anything else propagates untouched.
 */
export async function gotoSettled(page: Page, url: string) {
  try {
    await page.goto(url);
  } catch (error) {
    if (!/interrupted by another navigation/i.test(String(error))) throw error;
    await page.waitForLoadState('networkidle');
    await page.goto(url);
  }
  await settleStreamedSuspense(page);
}

/**
 * Wait until React has finished revealing its streamed Suspense content, so the
 * page segment exists in the document ONCE (#2479, #2312, #2316).
 *
 * WHAT IS ACTUALLY THERE. A route with a `loading.tsx` is wrapped in a Suspense
 * boundary, and React Fizz streams it in two pieces: the shell with the
 * skeleton, then — parked at the end of `<body>` — `<div hidden id="S:0">`
 * holding a COMPLETE copy of the resolved segment. Verified against a
 * production build of this app: every route with a `loading.tsx` serves that
 * container, and for `/account` it opens with the page's own `<h1>`.
 *
 * React 19 does not splice it in immediately. `$RC` marks the boundary and
 * schedules the reveal up to ~300ms later. Meanwhile the client bundle
 * hydrates and can render the boundary's children itself; when hydration wins
 * that race the skeleton is replaced in place while `S:0` is still sitting
 * there, and for that window the document holds two copies of every element in
 * the segment — including its testids and its DOM ids.
 *
 * Playwright's strict mode counts matched elements regardless of CSS
 * visibility (the same rule behind the `md:hidden` dual-list pitfall), so a
 * first assertion after `page.goto` throws instead of polling: a strict-mode
 * violation is raised on the first query and is never retried. That is the
 * `resolved to 2 elements` signature that has hit nine specs across the
 * scheduled suite.
 *
 * This is a WAIT, not a mask. A duplicate that does not go away still fails —
 * the container is only ever transient, so if it is still there after the
 * timeout something genuinely rendered twice and the test should say so.
 */
export async function settleStreamedSuspense(page: Page, timeout = 15_000) {
  await page.waitForFunction(
    () => !document.querySelector('body > div[hidden][id^="S:"]'),
    undefined,
    { timeout }
  );
}

/**
 * The marketing product's public host in this suite — the one MARKETING_HOSTS
 * entry playwright.config.ts gives the app server (e2e/helpers/marketingHost.ts,
 * #2926). One container serves it next to the internship host, and the app tells
 * them apart by the proxy's `X-Forwarded-Host` — which a spec forges to stand in
 * for "the browser is on the marketing site" (#2590). The host decides which of a
 * person's accounts they sign into, so it is the one header a two-world spec
 * cannot omit.
 */
export const MARKETING_HOST = E2E_MARKETING_HOST;

/** The header that makes a request arrive "on" `host`, for `request.*` calls and `setExtraHTTPHeaders`. */
export function asHost(host: string): Record<string, string> {
  return { 'x-forwarded-host': host };
}

export type ApiSignInResult = {
  /** True when NextAuth minted a session (no `error` in the URL it answered with). */
  ok: boolean;
  /** NextAuth's `?error=` value — the thrown authorize() message, e.g. `WRONG_WORLD_MARKETING` — or null. */
  error: string | null;
  /** The URL NextAuth wants the browser to go to (`json: 'true'` turns its 302 into this body). */
  url: string;
};

/**
 * Sign in through the NextAuth credentials provider itself — CSRF token and all,
 * no browser — arriving on a forged host (#2590). Pass `host` to sign in "on" the
 * marketing site (`MARKETING_HOST`); omit it for the default (internship) world.
 *
 * WHY NOT THE FORM. The form cannot be pointed at another host: Playwright sends
 * the real one. What a two-world spec needs to pin — the same address and
 * password signing into a DIFFERENT account per host, or being refused with
 * `WRONG_WORLD_*` — is decided inside authorize(), so the provider is called
 * directly, the way `signIn()` does, with the same header on the CSRF fetch and
 * on the POST (a spec that forged only one of the two would be testing a
 * request no proxy ever makes).
 *
 * The session cookie lands in `request`'s own jar, so a follow-up
 * `apiSession(request, host)` — or any `request.get('/api/...')` on the same
 * context — is that person, signed in on that host. It never touches a `Page`.
 */
export async function signInViaApi(
  request: APIRequestContext,
  email: string,
  password: string,
  opts: { host?: string; totp?: string; headers?: Record<string, string> } = {}
): Promise<ApiSignInResult> {
  const headers = { ...(opts.host ? asHost(opts.host) : {}), ...opts.headers };
  const csrf = await (await request.get('/api/auth/csrf', { headers })).json();
  const res = await request.post('/api/auth/callback/credentials', {
    headers,
    form: { csrfToken: csrf.csrfToken, email, password, totp: opts.totp ?? '', json: 'true' },
    maxRedirects: 0,
  });
  const body = await res.text();
  let url = '';
  try {
    url = (JSON.parse(body) as { url?: string }).url ?? '';
  } catch {
    url = res.headers()['location'] ?? '';
  }
  let error: string | null = null;
  try {
    error = new URL(url, 'http://placeholder.invalid').searchParams.get('error');
  } catch {
    /* an unparsable URL carries no error code */
  }
  return { ok: !error && url !== '', error, url };
}

/**
 * The session `/api/auth/session` returns for `request` when it arrives on
 * `host` — `null` when there is none. A session presented on the OTHER world's
 * host is refused server-side (the session callback returns null), so this is
 * also how a spec asserts "signed in here, and still nowhere on the other site".
 */
export async function apiSession(
  request: APIRequestContext,
  host?: string
): Promise<{ user: { id?: string; email?: string | null; role?: string; orgId?: string | null } } | null> {
  const res = await request.get('/api/auth/session', { headers: host ? asHost(host) : {} });
  const session = await res.json().catch(() => null);
  return session && session.user ? session : null;
}
