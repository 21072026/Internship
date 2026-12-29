import { E2E_MARKETING_HOST } from './e2e/helpers/marketingHost';
import { defineConfig, devices } from '@playwright/test';
import webpush from 'web-push';
import { marketingHosts } from './src/lib/servedHosts';
import { BRAND_E2E_HOST } from './e2e/helpers/hosts';

/**
 * E2E config.
 *
 * - Local default: starts the dev server and tests http://localhost:3000.
 *   Run headed to watch: `npm run test:e2e -- --headed`.
 * - CI: builds + `next start`, runs headless against localhost.
 * - Against a deployed env: set BASE_URL (e.g. BASE_URL=https://preview.interncrm.com),
 *   which skips the local webServer and tests the remote URL.
 */
const externalBase = process.env.BASE_URL;
const PORT = 3000;
const localURL = `http://localhost:${PORT}`;

// ── The `isolation` project (#1566) ──────────────────────────────────────────
// A SECOND app server, on its own port, booted with MT_ENFORCE_ISOLATION=true.
//
// WHY A SECOND SERVER. Playwright's `webServer` is a config-level option, not a
// per-project one, so "a project whose server has the flag on" can only mean
// "an extra server the project points its baseURL at". The alternative — a
// single server with the flag on — is not available to us: roughly 150 specs
// assume the single-tenant behaviour the flag switches off, and the flag itself
// is still un-flipped in production (docs/tenant-isolation.md). The default
// project therefore keeps the flag OFF and its results are unchanged.
//
// The project (and its server) is only assembled when the run actually asks for
// it, so `npm run test:e2e` and the CI smoke gate never pay for a second
// `next start`. Everything under e2e/isolation/ belongs to it and is excluded
// from the default project below — a spec there would otherwise run twice, once
// against a server that does not enforce anything.
export const ISOLATION_PORT = 3010;
export const ISOLATION_URL = `http://localhost:${ISOLATION_PORT}`;

// `--project=isolation` and `--project isolation` are both spellings Playwright
// accepts, and E2E_ISOLATION=1 covers a caller who selects it some other way
// (`--grep`, an IDE runner) and still needs the server.
function projectRequested(name: string): boolean {
  return process.argv.some(
    (arg, i) => arg === `--project=${name}` || (arg === '--project' && process.argv[i + 1] === name)
  );
}
const runsIsolation = process.env.E2E_ISOLATION === '1' || projectRequested('isolation');
// Worker processes re-`require` this file too, but they are forked with their
// OWN argv (pointing at Playwright's internal workerProcessEntry.js), not the
// `--project=isolation` the top-level `playwright test` command was called
// with — so `projectRequested('isolation')` silently comes back false in the
// worker, the `isolation` project drops out of ITS project list, and the run
// dies with "Project isolation not found in the worker process" before a
// single spec executes. Stamping the decision into process.env here, in the
// main process and before any worker is forked, means every worker inherits
// the SAME answer via env (which forked children DO get a copy of) instead of
// re-deriving a different one from argv (which they don't).
if (runsIsolation) process.env.E2E_ISOLATION = '1';
// An isolation run is an isolation run: the default project (and therefore the
// default server) is dropped from the config unless the command line asks for
// chromium by name. E2E_ISOLATION=1 used to leave the default project in place,
// which meant `E2E_ISOLATION=1 playwright test --grep …` started TWO `next dev`
// processes in the same working directory. Next has no per-port `distDir`, so
// both compile into `.next/` and overwrite each other's build manifests and
// webpack cache — intermittent 404s on /_next/static/chunks/* and ENOENT
// renames from whichever server loses the race, which reads as a flaky app
// rather than a config problem.
const runsDefault = projectRequested('chromium') || !runsIsolation;

if (runsIsolation && runsDefault) {
  // The only way to reach this is to name both projects explicitly (or set
  // E2E_ISOLATION=1 and pass --project=chromium). Refuse rather than start the
  // colliding pair described above: run the two suites as two commands.
  throw new Error(
    'The `chromium` and `isolation` projects each need their own Next server started from this ' +
      'working directory, and two of them would compile into the same .next/ directory. Run them ' +
      'as separate commands: `npm run test:e2e` and `npm run test:e2e:isolation`.'
  );
}

if (runsIsolation && externalBase) {
  // Fail loudly rather than silently testing the wrong thing: the whole point
  // of this project is a server WE started with the flag on, and a deployed
  // environment's flag is whatever it is (today: off, everywhere).
  throw new Error(
    'The `isolation` Playwright project boots its own server with MT_ENFORCE_ISOLATION=true ' +
      'and cannot run against a deployed BASE_URL. Unset BASE_URL and try again.'
  );
}
// Shared with e2e/health.spec.ts, which asserts both sides of the token gate.
export const E2E_HEALTH_TOKEN = 'e2e-health-token';
// Shared with e2e/inbound-email.spec.ts. CI serves a production build, and
// since #870 the inbound webhook's fail-open is dev-only — so without this the
// endpoint answers 401 to everything. Setting it also makes the spec exercise
// the shape production actually runs (secret required AND supplied) instead of
// the lenient path.
export const E2E_INBOUND_SECRET = 'e2e-inbound-secret';
// Shared with e2e/email-suppression.spec.ts (#1692): the bounce webhook's shared
// secret. Like INBOUND_SECRET, a production build refuses every call without it.
export const E2E_EMAIL_WEBHOOK_SECRET = 'e2e-email-webhook-secret';
// Shared with e2e/job-queue-health.spec.ts (#1674): the operator address the
// dead-letter alert mails when the queue is not empty.
export const E2E_ALERT_EMAIL_TO = 'ops-alert@e2e.local';
// Shared with e2e/meeting-end.spec.ts. Unset, /api/webhooks/jaas answers 404
// to everything and the live-room assertions would be vacuous.
export const E2E_JAAS_WEBHOOK_SECRET = 'e2e-jaas-webhook-secret';
// Shared with e2e/push-devices.spec.ts (#1716). `pushConfigured()` is false
// without VAPID keys, and with it false the /account push device list hides
// itself — the section is deliberately not shown on a deployment that can never
// fill it — so the spec would assert against nothing.
//
// GENERATED per run rather than hard-coded: this is a real P-256 private key
// (web-push refuses anything else at `setVapidDetails` time, so a placeholder
// string would leave push "unconfigured" again), and a private key belongs in
// no repository, throwaway or not. Nothing is ever delivered with it — no spec
// creates a real browser subscription, so no `webpush.sendNotification` call
// leaves the machine.
const e2eVapid = webpush.generateVAPIDKeys();
// Shared with e2e/google-calendar.spec.ts (#709). The Google OAuth token
// exchange and the Calendar write cannot be driven against real Google without
// a Cloud project and a human at a consent screen — which is why that slice sat
// unfinished. Pointing the app's Google endpoints at a local stub that speaks
// the same wire format makes the app's own half of the flow testable: state
// signing, token sealing, refresh, event create/patch/delete, revoke.
export const E2E_GOOGLE_MOCK_PORT = 4599;
const googleMock = `http://127.0.0.1:${E2E_GOOGLE_MOCK_PORT}`;
// Shared with e2e/sso-roundtrip.spec.ts (#1936). Enterprise SSO had no
// end-to-end coverage at all — the only recipe was a human clicking through the
// public mocksaml.com, which CI cannot depend on. This stub IdP signs real SAML
// assertions (and issues OIDC ID tokens, ready for #1929) with a key pair it
// generates at start-up, so the app's verification path runs for real and can
// also be handed assertions that are deliberately wrong. Unlike the Google
// stub, the app needs no env pointing at it: a tenant's IdP endpoint is stored
// per organization, so the spec seeds the port into the org row it creates.
export const E2E_IDP_MOCK_PORT = 4600;
// Shared with e2e/audit-stream.spec.ts (#2012). A local stand-in for a SIEM
// receiver: records the signed batches the audit stream POSTs and can be
// switched into an outage, so the cursor/replay contract is tested for real.
// The app server below runs with AUDIT_DRAIN_ALLOW_INSECURE_RECEIVERS=1 so a
// plain-http loopback URL is accepted as a receiver; no deployment sets it.
export const E2E_AUDIT_SINK_PORT = 4601;
// Shared with e2e/password-policy.spec.ts (#1544). A local stand-in for the
// Have I Been Pwned range API: the app's breach screening runs against it, so
// CI never calls the real service and the spec can switch it into an outage to
// prove the lookup fails open. HIBP_RANGE_URL points the app at it and
// HIBP_ALLOW_INSECURE_STUB=1 lets a plain-http loopback URL past the SSRF
// guard — a test-only switch no deployment sets.
export const E2E_HIBP_MOCK_PORT = 4602;
// Shared with e2e/klaviyo-connector.spec.ts. A local stand-in for the Klaviyo
// API (profiles + lists, JSON:API paging, 429 + Retry-After): the pull
// connector runs for real against it, and no run ever calls the provider.
// KLAVIYO_API_BASE_URL points the app at it, honoured only with KLAVIYO_ALLOW_INSECURE_STUB=1
// (which also skips the SSRF guard for it) — a test-only pair no deployment sets.
export const E2E_KLAVIYO_MOCK_PORT = 4603;
// Shared with e2e/roster-feeds-console.spec.ts (#1967). A local stand-in for a
// tenant's HR export URL, so a roster feed's "Run now" fetches a real file over
// the real transport. ROSTER_FEED_ALLOW_INSECURE_STUB=1 on the app server lets
// exactly a plain-http 127.0.0.1 URL past the https rule and the SSRF guard —
// a test-only switch no deployment sets.
export const E2E_ROSTER_SOURCE_PORT = 4604;
// A local stand-in for the GitHub issues API (#3132) — see e2e/support/github-mock.mjs.
export const E2E_GITHUB_MOCK_PORT = 4605;
// Shared with e2e/chat-install.spec.ts (#1935): a local stand-in for Slack's
// OAuth token endpoint, so the app-install exchange runs for real offline.
export const E2E_SLACK_MOCK_PORT = 4606;
// Shared with e2e/chat-teams-messages.spec.ts (#3322): the Bot Framework's
// OpenID metadata + JWKS, and a signer for the spec's tokens.
export const E2E_BOTFRAMEWORK_MOCK_PORT = 4607;
// Shared with e2e/microsoft-calendar.spec.ts (#1991): the Microsoft identity
// platform token endpoint and the Graph calendar API, stubbed like Google's.
export const E2E_MICROSOFT_MOCK_PORT = 4608;
const microsoftMock = `http://127.0.0.1:${E2E_MICROSOFT_MOCK_PORT}`;
// The marketing product's host (#2926). There is no built-in one any more, so the
// suite names its own (e2e/helpers/marketingHost.ts). Set on process.env, not only
// on a webServer's env, because three parties must agree on it: both app servers
// below (Playwright starts them with process.env underneath their own env), every
// spec that forges `x-forwarded-host` with it, and the workers, which inherit
// process.env — `*.unit.spec.ts` files resolve the marketing world in-process.
process.env.MARKETING_HOSTS = E2E_MARKETING_HOST;

// Whether the app servers enforce the strict CSP (#1552) — see the env blocks below.
const CSP_ENFORCE_E2E = process.env.E2E_CSP_MODE === 'report' ? '0' : '1';
// The customer-mail lock (src/lib/customerMailLockRule.ts) is ON by default for
// every MARKETING org; the mail specs assert deliveries to (and drafts for)
// marketing leads, so the suite opens it. On process.env for the same reason as
// above: the app servers AND the workers (specs that run a cron in-process)
// must agree. The lock's own decision is unit-tested
// (scripts/test/customer-mail-lock.test.mjs); no deployment sets this.
process.env.MARKETING_CUSTOMER_MAIL_ENABLED = '1';

// ── Quarantine (#1610) ──────────────────────────────────────────────────────
// A test tagged `@quarantine` is known-flaky and on a deadline: it carries an
// issue link and an expiry date (`npm run check:quarantine` fails without them
// or once the date has passed). Every GATING run leaves it out — here, once, so
// no workflow can forget a flag — and the scheduled full suite runs the
// quarantined set again in a separate, non-gating step with
// `E2E_QUARANTINE=only`, so it still runs and still reports. A CLI
// `--grep-invert` replaces this default, which is fine: nothing in CI passes one.
const quarantineOnly = process.env.E2E_QUARANTINE === 'only';
const QUARANTINE = /@quarantine/;

export default defineConfig({
  testDir: './e2e',
  ...(quarantineOnly ? { grep: QUARANTINE } : { grepInvert: QUARANTINE }),
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL: externalBase || localURL,
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    // The app registers /sw.js on every role shell; requests served through a
    // service worker bypass page.route(), silently disabling API mocks (the
    // document-requirements pagination mock was the first casualty). No spec
    // needs a live SW (pwa.spec fetches /sw.js as a static asset), so block it.
    serviceWorkers: 'block',
    // The app answers Accept-Language on a first visit (#1384), so the browser's
    // language is now an input. Pinned, so a runner whose system locale is not
    // English cannot turn every English-copy assertion red. A spec that tests
    // negotiation sets its own header or `locale`.
    locale: 'en-US',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    // Returning-visitor state: consent already given so the banner stays hidden
    // and never overlaps page actions. legal-consent.spec overrides this.
    storageState: './e2e/.state/consent.json',
  },
  projects: [
    // Dropped for an isolation run, so `E2E_ISOLATION=1 playwright test` (no
    // --project) cannot point 1000+ specs at a :3000 that was never started.
    ...(runsDefault
      ? [
        {
          name: 'chromium',
          use: { ...devices['Desktop Chrome'] },
          // Two exclusions, for two different reasons:
          //   e2e/isolation/** belongs to the `isolation` project below (#1566);
          //     those specs assert cross-tenant behaviour that only holds with
          //     MT_ENFORCE_ISOLATION on.
          //   e2e/release-media.spec.ts is a capture PRODUCER, not a test (#2233):
          //     it writes PNG/WebM into public/release-media/, so a run in the PR
          //     gate or the scheduled suite would rewrite committed bytes on an
          //     unrelated change.
          testIgnore: ['**/isolation/**', '**/release-media.spec.ts'],
        },
      ]
      : []),
    ...(runsIsolation
      ? [
        {
          name: 'isolation',
          testMatch: '**/isolation/**/*.spec.ts',
          use: { ...devices['Desktop Chrome'], baseURL: ISOLATION_URL },
        },
      ]
      : []),
    ...(process.env.CAPTURE_RELEASE_MEDIA
      ? [
        {
          name: 'release-media',
          testMatch: /release-media\.spec\.ts/,
          use: { ...devices['Desktop Chrome'] },
        },
      ]
      : []),
  ],
  // Only spin up the app locally; when BASE_URL targets a deployed env, skip it.
  // `runsDefault` / `runsIsolation` keep each run to the servers it needs: an
  // ordinary run never boots the isolation server, and `--project=isolation`
  // never boots the default one.
  webServer: externalBase
    ? undefined
    : [
      ...(runsDefault ? [
      {
        command: `node e2e/support/google-mock.mjs`,
        url: `${googleMock}/__state`,
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
        env: { GOOGLE_MOCK_PORT: String(E2E_GOOGLE_MOCK_PORT) },
      },
      {
        command: `node e2e/support/idp-mock.mjs`,
        url: `http://127.0.0.1:${E2E_IDP_MOCK_PORT}/__state`,
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
        env: { IDP_MOCK_PORT: String(E2E_IDP_MOCK_PORT) },
      },
      {
        command: `node e2e/support/hibp-mock.mjs`,
        url: `http://127.0.0.1:${E2E_HIBP_MOCK_PORT}/__state`,
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
        env: { HIBP_MOCK_PORT: String(E2E_HIBP_MOCK_PORT) },
      },
      {
        command: `node e2e/support/klaviyo-mock.mjs`,
        url: `http://127.0.0.1:${E2E_KLAVIYO_MOCK_PORT}/__state`,
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
        env: { KLAVIYO_MOCK_PORT: String(E2E_KLAVIYO_MOCK_PORT) },
      },
      {
        command: `node e2e/support/botframework-mock.mjs`,
        url: `http://127.0.0.1:${E2E_BOTFRAMEWORK_MOCK_PORT}/__state`,
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
        env: { BOTFRAMEWORK_MOCK_PORT: String(E2E_BOTFRAMEWORK_MOCK_PORT) },
      },
      {
        command: `node e2e/support/slack-mock.mjs`,
        url: `http://127.0.0.1:${E2E_SLACK_MOCK_PORT}/__state`,
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
        env: { SLACK_MOCK_PORT: String(E2E_SLACK_MOCK_PORT) },
      },
      {
        command: `node e2e/support/microsoft-mock.mjs`,
        url: `${microsoftMock}/__state`,
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
        env: { MICROSOFT_MOCK_PORT: String(E2E_MICROSOFT_MOCK_PORT) },
      },
      {
        command: `node e2e/support/github-mock.mjs`,
        url: `http://127.0.0.1:${E2E_GITHUB_MOCK_PORT}/__state`,
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
        env: { GITHUB_MOCK_PORT: String(E2E_GITHUB_MOCK_PORT) },
      },
      {
        command: `node e2e/support/roster-source.mjs`,
        url: `http://127.0.0.1:${E2E_ROSTER_SOURCE_PORT}/__state`,
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
        env: { ROSTER_SOURCE_PORT: String(E2E_ROSTER_SOURCE_PORT) },
      },
      {
        command: `node e2e/support/audit-sink.mjs`,
        url: `http://127.0.0.1:${E2E_AUDIT_SINK_PORT}/__state`,
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
        env: { AUDIT_SINK_PORT: String(E2E_AUDIT_SINK_PORT) },
      },
      {
        command: process.env.CI ? 'npm run start' : 'npm run dev',
        url: localURL,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
        // Production's setting, on purpose (#2470). Nothing sits in front of
        // this server, so the e2e helpers play the one-hop proxy themselves:
        // `floodIp()`/`freshIp()` (e2e/helpers/rateLimit.ts) send the
        // X-Forwarded-For such a proxy produces, and the #858 spoofing test in
        // rate-limit.spec.ts proves a rotating LEFTMOST entry buys nothing under
        // exactly the configuration it would be attempted against. `0` used to
        // be set here and the helpers leaned on X-Real-IP being trusted at `0`
        // — the hole #2470 closed; at `0` every request is now one shared
        // bucket and the helpers' isolation would silently do nothing.
        env: {
          // The strict nonce CSP ENFORCED (#1552, docs/csp.md): every spec runs
          // under the policy production gets once CSP_ENFORCE=1 is flipped there,
          // so a page that needs an inline script or eval goes red here first.
          // E2E_CSP_MODE=report runs the deployments' current report-only mode.
          CSP_ENFORCE: CSP_ENFORCE_E2E,
          TRUSTED_PROXY_COUNT: '1',
          // E2E must never deliver real mail from a developer's loaded .env;
          // synchronous route mail would otherwise wait on that external SMTP.
          SMTP_USER: '',
          SMTP_BULK_USER: '',
          // Exercises the gated shape of /api/health (#897). Unset, the endpoint
          // keeps its legacy fully-public response and health.spec.ts's
          // assertions about what an anonymous caller may see would be vacuous.
          HEALTH_TOKEN: E2E_HEALTH_TOKEN,
          // Operator alert address (#1674). Pinned to a synthetic one rather
          // than left to whatever the environment inherits: the dead-letter
          // alert's "silent when green, one mail when not" contract is only
          // testable when an address exists, and a real one must never be the
          // address a test run picks up. SMTP_USER is blank above, so the send
          // still stops at a SKIPPED EmailLog row.
          ALERT_EMAIL_TO: E2E_ALERT_EMAIL_TO,
          // Off by default; e2e/error-ledger.spec.ts drives it.
          ERROR_ALERT_ENABLED: '1',
          INBOUND_SECRET: E2E_INBOUND_SECRET,
          EMAIL_WEBHOOK_SECRET: E2E_EMAIL_WEBHOOK_SECRET,
          // Shared with e2e/error-boundary.spec.ts (#1602). Unlocks the two
          // test-only routes that throw on purpose so the route-level error
          // boundaries can be exercised; a NODE_ENV check would not work here
          // because CI serves a production build. Unset everywhere else, so the
          // routes are a 404 on preview and production.
          E2E_ERROR_ROUTES: '1',
          // The marketing world's own sender identity (#2578). Postal campaigns
          // refuse to print and post without it (409 `operator_missing`), so the
          // postal and sales-channel specs need a complete set. Synthetic on
          // purpose — never a real operator's name or address; the refusal
          // itself is unit-tested (scripts/test/marketing-operator-guard.test.mjs).
          MARKETING_OPERATOR_NAME: 'Example Operator GmbH',
          MARKETING_OPERATOR_EMAIL: 'operator@example.test',
          MARKETING_OPERATOR_ADDRESS: 'Musterstraße 1, 10115 Berlin',
          // Self-serve tenant signup (#1749) is OFF by default everywhere; the
          // e2e server turns it on so e2e/signup-org.spec.ts can drive it. The
          // off state is pinned by scripts/test/self-serve-signup.test.mjs.
          SELF_SERVE_SIGNUP: 'true',
          // Per-model database query tally for the N+1 report (#1608,
          // e2e/db-query-report.spec.ts). Same opt-in shape as E2E_ERROR_ROUTES:
          // unset everywhere else, where /api/dev/db-tally is a 404.
          DB_QUERY_TALLY: '1',
          JAAS_WEBHOOK_SECRET: E2E_JAAS_WEBHOOK_SECRET,
          // Web Push (#1464/#1716): makes `pushConfigured()` true so the account
          // page renders its push device list. Keys are generated above, per run.
          VAPID_PUBLIC_KEY: e2eVapid.publicKey,
          VAPID_PRIVATE_KEY: e2eVapid.privateKey,
          VAPID_SUBJECT: 'mailto:e2e@e2e.local',
          // Google Calendar (#709): credentials that only mean anything to the
          // local stub above, plus the master switch the integration is gated
          // on. Production ships with GOOGLE_CALENDAR_ENABLED unset.
          GOOGLE_CLIENT_ID: 'e2e-google-client',
          GOOGLE_CLIENT_SECRET: 'e2e-google-secret',
          GOOGLE_CALENDAR_ENABLED: '1',
          GOOGLE_OAUTH_TOKEN_URL: `${googleMock}/token`,
          GOOGLE_OAUTH_REVOKE_URL: `${googleMock}/revoke`,
          GOOGLE_CALENDAR_API_BASE: `${googleMock}/calendar/v3`,
          // Microsoft 365 / Outlook (#1991): synthetic credentials that only the
          // local stub accepts, plus its default-off master switch.
          MICROSOFT_CLIENT_ID: 'e2e-microsoft-client',
          MICROSOFT_CLIENT_SECRET: 'e2e-microsoft-secret',
          MICROSOFT_CALENDAR_ENABLED: '1',
          MICROSOFT_OAUTH_AUTHORIZE_URL: `${microsoftMock}/authorize`,
          MICROSOFT_OAUTH_TOKEN_URL: `${microsoftMock}/token`,
          MICROSOFT_GRAPH_API_BASE: `${microsoftMock}/v1.0`,
          // The audit stream (#2012): lets the local sink above be registered
          // as a receiver over plain http on a loopback port, which the URL
          // rule and the SSRF guard otherwise refuse. Test-only switch.
          AUDIT_DRAIN_ALLOW_INSECURE_RECEIVERS: '1',
          // The chat apps (#1958): an in-process platform stand-in, so no spec
          // ever calls Slack or Microsoft. Test-only switch.
          CHAT_APPS_STUB_CLIENT: '1',
          // …and delivering through it, so a ledger retry (#1960) really sends.
          CHAT_APPS_ENABLED: '1',
          // The install flow (#1935) against the local Slack stub above; the
          // Teams admin consent is a redirect only, so it needs no stub.
          // Synthetic test credentials — never a real app's.
          SLACK_CLIENT_ID: 'e2e-slack-client',
          SLACK_CLIENT_SECRET: 'e2e-slack-secret',
          SLACK_SIGNING_SECRET: 'e2e-slack-signing-secret',
          // The chat interaction endpoint (#1948) may post its reply to a
          // loopback response_url (the spec's own sink) instead of hooks.slack.com.
          // Test-only switch.
          CHAT_RESPONSE_URL_ALLOW_INSECURE_STUB: '1',
          SLACK_API_BASE: `http://127.0.0.1:${E2E_SLACK_MOCK_PORT}`,
          SLACK_OAUTH_AUTHORIZE_URL: `http://127.0.0.1:${E2E_SLACK_MOCK_PORT}/oauth/v2/authorize`,
          TEAMS_APP_ID: 'e2e-teams-app',
          TEAMS_APP_PASSWORD: 'e2e-teams-password',
          // The Teams messaging endpoint's JWT check (#3322) against the stub above.
          TEAMS_OPENID_METADATA_URL: `http://127.0.0.1:${E2E_BOTFRAMEWORK_MOCK_PORT}/openidconfiguration`,
          // The Teams directory read (#3327): tenant token + Graph users from the
          // same stub, behind its flag.
          TEAMS_LOGIN_BASE: `http://127.0.0.1:${E2E_BOTFRAMEWORK_MOCK_PORT}`,
          GRAPH_API_BASE: `http://127.0.0.1:${E2E_BOTFRAMEWORK_MOCK_PORT}`,
          TEAMS_GRAPH_DIRECTORY_ENABLED: '1',
          // The Teams tab sign-in (#1954): our Entra app id, and the stub's key set
          // standing in for Entra's — so the tab's token is signed by the spec.
          TEAMS_SSO_CLIENT_ID: 'e2e-teams-sso-client',
          TEAMS_SSO_JWKS_URL: `http://127.0.0.1:${E2E_BOTFRAMEWORK_MOCK_PORT}/keys`,
          // Bug-report session replay (#3131): off by default in a production
          // build, which is what the e2e server is — the replay spec needs it on.
          FEEDBACK_REPLAY_ENABLED: '1',
          // "Create GitHub issue" (#3132) against the local stand-in above.
          // Test-only switch; the repo name is a synthetic example.
          SUPPORT_GITHUB_REPO: 'example-org/example-repo',
          SUPPORT_GITHUB_TOKEN: 'e2e-github-token',
          SUPPORT_GITHUB_API_BASE: `http://127.0.0.1:${E2E_GITHUB_MOCK_PORT}`,
          SUPPORT_GITHUB_ALLOW_INSECURE_STUB: '1',
          // Breached-password screening (#1544) against the local stub above.
          HIBP_RANGE_URL: `http://127.0.0.1:${E2E_HIBP_MOCK_PORT}/range`,
          HIBP_ALLOW_INSECURE_STUB: '1',
          // The Klaviyo pull connector (docs/integrations/klaviyo.md) against
          // the local stand-in above. Test-only switch.
          KLAVIYO_API_BASE_URL: `http://127.0.0.1:${E2E_KLAVIYO_MOCK_PORT}`,
          KLAVIYO_ALLOW_INSECURE_STUB: '1',
          // Roster feeds (#1967) against the local HR-export stub above.
          ROSTER_FEED_ALLOW_INSECURE_STUB: '1',
          // OIDC SSO (#1929) against the stub IdP above, which speaks plain
          // http on loopback: lets exactly 127.0.0.1/localhost past the SSRF
          // guard for discovery, JWKS and token. Test-only switch.
          SSO_ALLOW_INSECURE_STUB: '1',
          // Social sign-in (#1962): all three providers point at the same stub
          // IdP (its OIDC half), so the whole flow — provider redirect, code,
          // verified ID token, linking — runs with no external network.
          SOCIAL_SIGN_IN: '1',
          SOCIAL_GOOGLE_CLIENT_ID: 'e2e-oidc-client',
          SOCIAL_GOOGLE_CLIENT_SECRET: 'e2e-social-secret',
          SOCIAL_GOOGLE_ISSUER: `http://127.0.0.1:${E2E_IDP_MOCK_PORT}/oidc`,
          SOCIAL_GOOGLE_DISCOVERY_URL: `http://127.0.0.1:${E2E_IDP_MOCK_PORT}/oidc/.well-known/openid-configuration`,
          SOCIAL_MICROSOFT_CLIENT_ID: 'e2e-oidc-client',
          SOCIAL_MICROSOFT_CLIENT_SECRET: 'e2e-social-secret',
          SOCIAL_MICROSOFT_ISSUER: `http://127.0.0.1:${E2E_IDP_MOCK_PORT}/oidc`,
          SOCIAL_MICROSOFT_DISCOVERY_URL: `http://127.0.0.1:${E2E_IDP_MOCK_PORT}/oidc/.well-known/openid-configuration`,
          SOCIAL_LINKEDIN_CLIENT_ID: 'e2e-oidc-client',
          SOCIAL_LINKEDIN_CLIENT_SECRET: 'e2e-social-secret',
          SOCIAL_LINKEDIN_ISSUER: `http://127.0.0.1:${E2E_IDP_MOCK_PORT}/oidc`,
          SOCIAL_LINKEDIN_DISCOVERY_URL: `http://127.0.0.1:${E2E_IDP_MOCK_PORT}/oidc/.well-known/openid-configuration`,
          // The marketing hosts this server serves: the default list FIRST
          // (unchanged, so it stays the primary marketing host every link and
          // spec already uses) plus one host of the suite's own (#2922), which
          // e2e/host-brand.spec.ts maps to a test organization without taking
          // the shared host away from the specs that map that one.
          MARKETING_HOSTS: [...marketingHosts(), BRAND_E2E_HOST].join(','),
        },
      },
      ] : []),
      ...(runsIsolation ? [
      {
        // The same app, on its own port, with tenant isolation ENFORCED (#1566).
        // Deliberately lean: none of the stubs the default server wires up
        // (Google Calendar, the inbound-mail secret, the throwing error routes)
        // are involved in a cross-tenant read, and every one of them is another
        // way for this server to differ from the default one for a reason that
        // has nothing to do with the flag.
        command: process.env.CI ? 'npm run start' : 'npm run dev',
        url: ISOLATION_URL,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
        env: {
          // E2E_ISOLATION_FLAG=off runs the same project against a server with
          // the flag OFF — the way every deployment runs today (#3588). The
          // leak matrix then tests the hand-written tenant filters production
          // actually depends on, instead of the middleware that is dormant
          // there. Only the leak matrix is meant to run in that mode
          // (`npm run test:e2e:leak-matrix:flag-off`); the other isolation
          // specs assert the flag-on behaviour itself.
          MT_ENFORCE_ISOLATION: process.env.E2E_ISOLATION_FLAG === 'off' ? 'false' : 'true',
          CSP_ENFORCE: CSP_ENFORCE_E2E,
          PORT: String(ISOLATION_PORT),
          // NextAuth builds its callback URLs from this; left at the default
          // server's origin, the post-sign-in redirect walks off this server
          // and the spec signs in to the wrong one.
          NEXTAUTH_URL: ISOLATION_URL,
          // Same as the default server, so a rate-limited call made here keys
          // the way the helpers expect (see the comment above, #2470).
          TRUSTED_PROXY_COUNT: '1',
          SMTP_USER: '',
          SMTP_BULK_USER: '',
        },
      },
      ] : []),
    ],
});
