// An OBSERVER admin reads everything and changes nothing — the rule, pure and
// dependency-free: middleware (edge runtime) imports it, so it must import
// nothing (scripts/test/read-only-tier.test.mjs).
//
// `requirePermission()` already refuses an OBSERVER every write it guards. The
// routes that ask "an admin of the tenant, or one of the two seats" (goals,
// agendas, minutes, meetings, to-dos, projects …) never read the tier, and let
// an OBSERVER write. So the refusal is central, like the read-only
// impersonation session's (impersonationPolicyRule.ts): every write is refused
// unless its path is listed here, and a write route added tomorrow is covered
// by default.
//
// The tier is read from the JWT. That is safe because a tier change signs the
// person out everywhere (docs/role-access-matrix.md § Admin tiers), so no
// session outlives the tier it was minted with.

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Whole areas that stay open: the person's own account and preferences, the
 * public and machine doors (which do not act for the session), and the routes
 * that decide on the tier themselves.
 */
const OPEN_AREAS = [
  // The person's own account, preferences and devices.
  'account',
  'auth',
  'avatar',
  'calendar',
  'consent',
  'contributor-terms',
  'guidance',
  'impersonate',
  'newsletter',
  'notifications',
  'onboarding',
  'profile',
  'push',
  'realtime',
  'support',
  // Every route here asks the permission layer or one of the admin gates that do.
  'admin',
  // A person's own conversations and own to-do list; another person's are
  // refused in the route (`onlyReads()`, src/lib/programReach.ts).
  'conversations',
  'messages',
  'project-tasks',
  'todos',
  // Public forms, answers behind a personal link, telemetry.
  'apply',
  'company-inquiry',
  'contact-permission',
  'csp-report',
  'document-review',
  'email-action',
  'forms',
  'meeting-feedback',
  'partner',
  'profile-view',
  'public',
  'public-contact',
  'register',
  'report-subscriptions',
  'rsvp',
  'subscribe',
  'surveys',
  'telemetry',
  'track',
  'unsubscribe',
  // Machines: an API key, a signature or a shared secret, never the session —
  // and `integrations/{google,microsoft}`, the person's own calendar link.
  'cron',
  'inbound-email',
  'integrations',
  'jobs',
  'mail',
  'v1',
  'webhooks',
] as const;

/** Single routes that write only something of the caller's own. */
const OPEN_ROUTES = [
  /^\/api\/events\/[^/]+\/register$/,
  /^\/api\/meetings\/[^/]+\/feedback$/,
];

/** Where the middleware sends a refused write: a handler that audits it and answers 403. */
export const TIER_REFUSAL_PATH = '/api/account/read-only-refusal';
/** The refused path, for the audit row. */
export const REFUSED_PATH_HEADER = 'x-refused-path';

/** Is this write refused to an OBSERVER? */
export function observerWriteBlocks(method: string, pathname: string): boolean {
  if (!WRITE_METHODS.has(method.toUpperCase()) || !pathname.startsWith('/api/')) return false;
  const area = pathname.split('/')[2] ?? '';
  if ((OPEN_AREAS as readonly string[]).includes(area)) return false;
  return !OPEN_ROUTES.some((r) => r.test(pathname));
}
