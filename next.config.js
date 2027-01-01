/** @type {import('next').NextConfig} */

// The Content-Security-Policy lives in src/lib/cspPolicy.cjs (#1552), which
// also builds the strict nonce policy src/middleware.ts sends report-only on
// page requests — one set of host lists, so the two cannot drift. This is the
// ENFORCED policy: same-origin by default, inline/eval still allowed for
// scripts until the report-only stream says the strict one is safe.
//
// Growth analytics (#1242): NEXT_PUBLIC_* vars are inlined at build time, so the
// policy names only the providers this build actually has.
const { buildCsp, JAAS } = require('./src/lib/cspPolicy.cjs');
const csp = buildCsp(process.env);

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // camera/microphone/display-capture are granted to the app itself and to the
  // embedded Jitsi rooms only (8x8.vc is our JaaS tenant, meet.jit.si the older
  // public rooms) — a blanket `camera=()` disables them for every frame, which
  // would leave the meeting panel with a picture of nobody. geolocation stays
  // fully denied.
  {
    key: 'Permissions-Policy',
    value: [
      `camera=(self "https://meet.jit.si" "${JAAS}")`,
      `microphone=(self "https://meet.jit.si" "${JAAS}")`,
      `display-capture=(self "https://meet.jit.si" "${JAAS}")`,
      'geolocation=()',
    ].join(', '),
  },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
];

// Owned here rather than by the route: see the partner-media entry in headers().
const PARTNER_MEDIA_CSP = "default-src 'none'; sandbox";

const embedSecurityHeaders = securityHeaders.filter((h) => h.key !== 'Content-Security-Policy' && h.key !== 'X-Frame-Options');

// Release fragments (#1275): the version shown to users is BASE (package.json)
// plus the pending fragments under releases/unreleased/, derived here at build
// time and inlined via env. PRs never edit package.json/CHANGELOG/releaseNotes
// directly — see releases/README.md; a scheduled workflow later compacts the
// fragments into those canonical files through a normal PR.
// Addresses people type, or a password manager and a scanner ask for, instead of
// ours. A word that belongs to one language opens that language's page, with or
// without the language in front. Never list an address that has a page.
const GUESSED_ADDRESSES = [
  ...['/login', '/log-in', '/signin', '/sign-in', '/auth', '/auth/login', '/anmelden', '/giris'].map((s) => [s, '/auth/signin']),
  ...['/register', '/registrieren', '/kayit'].map((s) => [s, '/auth/register']),
  ...['/sign-up', '/get-started', '/start'].map((s) => [s, '/signup']),
  ...['/trial', '/free-trial', '/try', '/book-demo', '/request-demo'].map((s) => [s, '/demo']),
  ...['/forgot-password', '/password-reset', '/reset-password', '/passwort-vergessen', '/sifremi-unuttum'].map((s) => [s, '/auth/forgot']),
  ['/dashboard', '/auth/signin'], // sends somebody signed in to their own home
  ['/profile', '/account'],
  ['/settings', '/account'],
  ['/.well-known/change-password', '/account#password'],
  ['/security.txt', '/.well-known/security.txt'],
  ['/security', '/trust'],
  ['/docs', '/developers'],
  ['/changelog', '/release-notes'],
  ...['/privacy-policy', '/data-protection'].map((s) => [s, '/privacy']),
  ...['/terms-of-service', '/terms-and-conditions', '/tos'].map((s) => [s, '/terms']),
  ...['/home', '/about', '/about-us'].map((s) => [s, '/']),
  ...['/contact', '/support', '/contact-us'].map((s) => [s, '/imprint']),
  ...[
    ['de', 'impressum', 'imprint'], ['de', 'kontakt', 'imprint'], ['de', 'datenschutz', 'privacy'], ['de', 'agb', 'terms'],
    ['de', 'preise', 'pricing'], ['de', 'barrierefreiheit', 'accessibility'], ['de', 'loesungen', 'solutions'],
    ['tr', 'iletisim', 'imprint'], ['tr', 'gizlilik', 'privacy'], ['tr', 'fiyatlar', 'pricing'], ['tr', 'cozumler', 'solutions'],
  ].flatMap(([lang, word, page]) => [[`/${word}`, `/${lang}/${page}`], [`/${lang}/${word}`, `/${lang}/${page}`]]),
  ['/ueber-uns', '/de'], ['/de/ueber-uns', '/de'], ['/hakkimizda', '/tr'], ['/tr/hakkimizda', '/tr'],
];

// The same words typed behind a language, by somebody who reads `/de` and edits the
// address. The pages for an account have no language URL (src/lib/localePath.ts):
// they open without it, in the language of the visit.
const NO_LANGUAGE_URL = /^\/(auth|account|\.well-known)(\/|#|$)/;
const GUESSED_BEHIND_A_LANGUAGE = [
  ...GUESSED_ADDRESSES
    .filter(([source, to]) => !/^\/(tr|de)(\/|$)/.test(to) && !source.includes('.'))
    .map(([source, to]) => [`/:lang(tr|de)${source}`, NO_LANGUAGE_URL.test(to) ? to : `/:lang${to === '/' ? '' : to}`]),
  ['/:lang(tr|de)/auth/:page+', '/auth/:page+'],
  ['/:lang(tr|de)/account', '/account'],
];

const pkg = require('./package.json');
const release = require('./scripts/release-derive.cjs');
// One release per fragment (#1457): the timeline assigns each pending fragment
// its own version, plus the date/time it was merged and the commit that brought
// it in (read from git, or from RELEASE_STAMPS where .git is absent — the Docker
// build, see .dockerignore). Throws on a malformed fragment, as before.
const { version: derivedVersion, timeline } = release.resolveRelease(__dirname, pkg.version);
const unreleasedEntries = release.unreleasedEntries(timeline);

// Admin API explorer: the OpenAPI description of every route under
// src/app/api is derived HERE, at config load, exactly like the release
// fragments above. It has to happen at build time - the Docker runner stage
// copies only public/, .next/, node_modules/, package.json and prisma/, so
// src/app/api does not exist when a request arrives - and it is inlined into
// the server bundle through `env` below, which is also why nothing under src/
// imports a generated file: `npx tsc --noEmit` on a fresh clone has nothing to
// miss. Failure degrades to an empty spec (the endpoint then answers 503 with
// "rebuild") rather than taking the whole config down with it, and buildSpec()
// returns null instead of throwing when src/app/api is missing. The runner stage
// ships neither src/ nor this file, so it never runs in the production container
// at all - `next start` uses the config baked into required-server-files.json -
// but a partial checkout must not be able to turn a docs generator into a build
// failure. See docs/api-explorer.md.
const openapi = require('./scripts/openapi-generate.cjs');
let openapiSpec = '';
try {
  const built = openapi.buildSpec(__dirname);
  if (built) openapiSpec = JSON.stringify(built.spec);
} catch (error) {
  console.warn(`next.config: OpenAPI derivation failed (${error.message}); /api/admin/openapi will report that it needs a rebuild.`);
}

const nextConfig = {
  reactStrictMode: true,
  env: {
    APP_DERIVED_VERSION: derivedVersion,
    // The whole internal API description, ~300 KB of JSON. Read by
    // src/app/api/admin/openapi/route.ts and served to admins only.
    APP_OPENAPI_SPEC: openapiSpec,
    // One RELEASE_NOTES entry PER not-yet-compacted change (newest first), or
    // '' when no pending fragment carries user-facing notes.
    APP_UNRELEASED_ENTRIES: unreleasedEntries.length ? JSON.stringify(unreleasedEntries) : '',
  },
  // pdf-parse/mammoth pull in Node-only deps (pdfjs) — keep them out of the
  // webpack server bundle so they load as plain CJS at runtime.
  // imapflow/mailparser are Node-only too (net/tls, iconv) and are used by the
  // inbound mail bridge started from instrumentation.ts.
  // web-push is Node-only too (node:crypto, node:https) and does its own
  // dynamic requires, so it stays out of the webpack server bundle (#1464).
  experimental: {
    // Next hands middleware a CLONE of every request body and, past this size,
    // silently TRUNCATES the copy the route reads (a warning in the log, no
    // error): the route then parses half a body. Its default, 10 MB, sat below
    // limits the app already promised — the admin JSON importers' 32 MiB
    // (src/lib/bodyLimitRule.ts), the 15 MB theme video upload — and the
    // affiliate settings file failed past 10 MB as "not a settings file"
    // (#3728, pinned on a production build by
    // e2e/affiliate-settings-transfer.spec.ts; `next dev` does not show it as
    // plainly). 40 MB is the
    // reverse proxy's cap (infra/README.md § Request body limit); the app's own
    // per-route limits stay the binding ones below it.
    middlewareClientMaxBodySize: '40mb',
  },
  serverExternalPackages: ['@prisma/client', 'bcryptjs', 'pdf-parse', 'mammoth', 'imapflow', 'mailparser', 'web-push'],
  // The E2E workflows build only to have something to test; ci.yml runs
  // `npm run lint` and `npx tsc --noEmit` on the same commit, so repeating both
  // inside `next build` there only lengthens the critical path of the gate.
  // The topic images skip them for the same reason. The prod and preview images
  // and a local build still check.
  typescript: { ignoreBuildErrors: process.env.NEXT_SKIP_BUILD_CHECKS === '1' },
  eslint: { ignoreDuringBuilds: process.env.NEXT_SKIP_BUILD_CHECKS === '1' },
  // The React that Next bundles can lose a finished refresh or navigation
  // (facebook/react#36134); see the loader for what it changes and when it goes.
  webpack(config, { isServer }) {
    if (!isServer) {
      config.module.rules.push({
        test: /[\\/]next[\\/]dist[\\/]compiled[\\/]react-dom[\\/]cjs[\\/]react-dom-client\.(production|development)\.js$/,
        use: [require.resolve('./scripts/react-dom-ping-loader.cjs')],
      });
    }
    return config;
  },
  // The admin sidebar's group hub pages (#3752) became tabs (#4138); an old
  // bookmark lands on the dashboard, whose sidebar shows every section.
  async redirects() {
    return [
      { source: '/admin/hub/:group', destination: '/admin', permanent: false },
      // Duplicates removed in #4181: the generated API reference and the one account page.
      { source: '/admin/api-docs', destination: '/developers', permanent: false },
      { source: '/admin/account', destination: '/account', permanent: false },
      // The three-file takeover screen was removed in #4554: the workbook import covers it.
      { source: '/admin/affiliates/migration', destination: '/admin/affiliates/import', permanent: false },
      ...[...GUESSED_ADDRESSES, ...GUESSED_BEHIND_A_LANGUAGE].map(([source, destination]) => ({ source, destination, permanent: false })),
    ];
  },
  async headers() {
    return [
      // Every path but the Teams tab: frame-ancestors 'none' + X-Frame-Options DENY.
      { source: '/:path((?!embed(?:/|$)).*)', headers: securityHeaders },
      // The Teams tab (#1954): everything above EXCEPT the two framing headers,
      // which src/middleware.ts sets per request — the Teams hosts while Teams
      // SSO is configured, 'none' + DENY while it is not. Asserted by
      // e2e/teams-embed-headers.spec.ts for both kinds of path.
      { source: '/embed', headers: embedSecurityHeaders },
      { source: '/embed/:path*', headers: embedSecurityHeaders },
      // A partner page's uploaded picture or video (#3535, #3732). The route sets
      // this policy itself, but Next applies these entries before a handler's own
      // headers and keeps the first value, so it only ever arrived from here: a
      // file opened on its own is a sandboxed document that may load nothing.
      // Listed after the catch-all above — for the same key the later entry wins.
      { source: '/api/public/partner-media/:id', headers: [{ key: 'Content-Security-Policy', value: PARTNER_MEDIA_CSP }] },
    ];
  },
};

module.exports = nextConfig;
