// The Content-Security-Policy, in ONE place (#1552).
//
// CommonJS for the same reason as analyticsCsp.cjs: next.config.js loads it
// before any TypeScript toolchain exists. It builds two policies from the same
// host lists, so the two can never disagree about who may serve us a script:
//
//   ENFORCED (no nonce) — the header next.config.js sets on every response,
//     unchanged since #1242: `script-src` still carries 'unsafe-inline' and
//     'unsafe-eval'. Byte-identical to the string next.config.js used to build
//     inline; scripts/test/csp-policy.test.mjs pins that.
//
//   STRICT (with a nonce) — sent by src/middleware.ts as
//     Content-Security-Policy-Report-Only on page requests, with a fresh nonce
//     per request. Its script-src is `'self' 'nonce-…' 'strict-dynamic'` plus
//     the hosts: no 'unsafe-inline', and 'unsafe-eval' only outside production
//     (React's dev runtime evaluates code; a production build does not). The
//     browser enforces NOTHING from it — it reports what the enforced policy
//     would block once it is swapped in, to /api/csp-report. That report stream
//     is what decides when enforcing it is safe (#1552, steps 2 and 3).
//
// style-src keeps 'unsafe-inline' in both: React writes `style` attributes,
// which a nonce cannot cover, and #1552 is about script-src.
//
// Next.js reads the nonce back out of the REQUEST header that carries this
// policy (content-security-policy or …-report-only) and stamps it on its own
// <script> tags; anything we inline ourselves reads it from `x-nonce`.

// The tawk.to live chat (#1174) is loaded on the landing page only, and only
// after the visitor accepts marketing cookies — but CSP headers are per-request,
// not per-component, so the hosts have to be allowed app-wide. Nothing is
// fetched from them until the consent gate in src/components/TawkChat.tsx opens.
const TAWK = 'https://*.tawk.to';
// The chat's emoji picker is loaded from jsdelivr rather than from tawk's own
// CDN. Pinned to that one path prefix — allowing all of cdn.jsdelivr.net would
// mean allowing anything anyone has ever published to npm.
const TAWK_EMOJI = 'https://cdn.jsdelivr.net/emojione/';
// Our JaaS (Jitsi as a Service) tenant, #1237. Two things need it: the meeting
// panel loads `<appId>/external_api.js` from this host (script-src), and that
// script then builds the call as an iframe on the same host (frame-src). Listed
// unconditionally rather than behind the JAAS_* env: these headers are baked at
// build time and the credentials only exist at runtime. One exact host, and the
// same one Permissions-Policy hands camera/microphone to.
const JAAS = 'https://8x8.vc';

// A CommonJS module (next.config.js loads it before any bundler runs), so require() is the import.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { analyticsCspHosts } = require('./analyticsCsp.cjs');

/** Where the browser posts what the report-only policy would have blocked. */
const CSP_REPORT_PATH = '/api/csp-report';

/**
 * @param {Record<string, string | undefined>} env  the NEXT_PUBLIC_* analytics
 *   variables (next.config.js passes process.env; the edge middleware passes
 *   them by name, because only named NEXT_PUBLIC_* reads are inlined there).
 * @param {{ nonce?: string, dev?: boolean, frameAncestors?: string[], connect?: string[] }} [opts]  a nonce turns on the strict
 *   script-src and the report endpoint; frameAncestors replaces 'none' and connect adds to
 *   connect-src (both the /embed tab only).
 */
/**
 * Who may frame the Teams tab (#1954, docs/teams-tab-sso.md) — ONLY for
 * /embed/*, and only while Teams SSO is configured (src/lib/embedSession.ts);
 * every other path keeps `frame-ancestors 'none'` + `X-Frame-Options: DENY`.
 * The hosts the Teams web, desktop and Microsoft 365 clients frame a tab from.
 * Slack has no tab surface, so no Slack host is here.
 */
const TEAMS_FRAME_ANCESTORS = [
  'https://teams.microsoft.com',
  'https://*.teams.microsoft.com',
  'https://*.cloud.microsoft',
  'https://*.office.com',
];

/**
 * What the Teams tab's own script fetches (#3686): @microsoft/teams-js loads the
 * current list of Teams/Microsoft 365 host origins from this one file at start,
 * checks every message from the host against it, and falls back to a list built
 * into the package when the fetch fails. connect-src refused it, so a host origin
 * added after our teams-js version shipped would have its messages dropped — the
 * tab's sign-in among them. The exact file only (a path in a CSP source is a
 * prefix match), and like TEAMS_FRAME_ANCESTORS only on /embed/* while Teams SSO
 * is configured.
 */
const TEAMS_CONNECT = ['https://res.cdn.office.net/teams-js/validDomains/json/validDomains.json'];

function buildCsp(env, opts = {}) {
  const analytics = analyticsCspHosts(env);
  const analyticsScript = analytics.script.join(' ');
  const analyticsConnect = analytics.connect.join(' ');
  const hosts = `${JAAS} ${TAWK} ${TAWK_EMOJI}${analyticsScript ? ` ${analyticsScript}` : ''}`;
  const scriptSrc = opts.nonce
    ? `script-src 'self' 'nonce-${opts.nonce}' 'strict-dynamic'${opts.dev ? " 'unsafe-eval'" : ''} ${hosts}`
    : `script-src 'self' 'unsafe-inline' 'unsafe-eval' ${hosts}`;
  const directives = [
    "default-src 'self'",
    scriptSrc,
    `style-src 'self' 'unsafe-inline' ${TAWK} ${TAWK_EMOJI}`,
    `img-src 'self' data: blob: ${TAWK} ${TAWK_EMOJI}`,
    `font-src 'self' ${TAWK}`,
    // wss: too — the chat holds a websocket open for incoming messages.
    `connect-src 'self' ${TAWK} wss://*.tawk.to${analyticsConnect ? ` ${analyticsConnect}` : ''}${opts.connect && opts.connect.length ? ` ${opts.connect.join(' ')}` : ''}`,
    // The chat plays a notification sound; media-src has no fallback here other
    // than default-src 'self', which would block it.
    `media-src 'self' ${TAWK}`,
    // The in-app meeting side panel embeds the Jitsi room we generate (#1054) —
    // narrow on purpose: only the hosts we actually create links for, and only
    // those hosts are allowed camera/microphone (keep this in sync with
    // EMBEDDABLE_MEETING_HOSTS in src/lib/meetingLink.ts). meet.jit.si carries
    // group/bulk meetings and recurring series (hybrid routing — JaaS is 1:1
    // only, src/lib/meetingRoom.ts), rooms created before the JaaS switch, and
    // the free-room fallback when a JaaS call fails. The chat widget renders
    // itself in an iframe, hence tawk.to here as well.
    `frame-src 'self' https://meet.jit.si ${JAAS} ${TAWK}`,
    `frame-ancestors ${opts.frameAncestors && opts.frameAncestors.length ? opts.frameAncestors.join(' ') : "'none'"}`,
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ];
  if (opts.nonce) directives.push(`report-uri ${CSP_REPORT_PATH}`);
  return directives.join('; ');
}

module.exports = { buildCsp, CSP_REPORT_PATH, JAAS, TEAMS_CONNECT, TEAMS_FRAME_ANCESTORS };
