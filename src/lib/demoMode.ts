// Public demo instance (#966).
//
// WHAT THIS IS
//   A separate deployment (demo.interncrm.com) running the same image against
//   its OWN database, seeded with prisma/seed-demo.mjs' fully synthetic data.
//   Visitors sign in with shared credentials shown on /demo and can actually
//   use the product — moving candidates through the pipeline, logging
//   interactions, creating projects.
//
// WHY IT IS WRITABLE
//   A read-only demo where every button returns 403 reads as a broken app, not
//   as a product. So writes are allowed by default and only a short, explicit
//   list is refused (DEMO_BLOCKED_WRITES below): the operations that would let
//   one visitor lock everyone else out, reach outside the demo, or park
//   arbitrary files on the host. Everything domain-shaped stays clickable.
//
// WHAT IS NOT HERE
//   There is no HTTP reset endpoint. Resetting is an operational job — a
//   scheduled workflow runs prisma/reset-demo.mjs on the server, which refuses
//   to touch a database whose name does not end in `_demo`. Keeping the
//   destructive path off the public internet means there is no reset secret to
//   leak and no route to misfire against production.
//
// ENV
//   DEMO_MODE=true  — activates everything in this file. Server-side only, and
//                     deliberately NOT NEXT_PUBLIC_: the banner is rendered by
//                     the server layout, so the flag never needs to reach the
//                     client bundle.

import type { Locale } from '@/i18n/config';
import { localizePath } from '@/lib/localePath';
import { configuredSite } from '@/lib/demoHandoff';

/** True only on the public demo deployment. */
export const IS_DEMO_MODE: boolean = process.env.DEMO_MODE === 'true';

/**
 * Write requests refused on the demo, as `[pattern, why]` pairs.
 *
 * Anchored regexes rather than prefixes, because the paths that matter include
 * dynamic segments (`/api/admin/users/<id>/erase`) and a prefix check would
 * either miss them or over-match a sibling route.
 *
 * Three kinds of thing are on this list, and nothing else belongs here:
 *   1. account takeover / lockout — the demo accounts are shared, so one
 *      visitor changing a password or wiping an account ends the demo for
 *      everyone until the next reset;
 *   2. reach outside the demo — a webhook posts to any URL the caller names
 *      (an SSRF egress from the production host), an API key is a credential,
 *      and the mail tester takes an arbitrary recipient;
 *   3. arbitrary file storage — uploads let an anonymous visitor park whatever
 *      they like on the box, which is a content-hosting liability rather than a
 *      feature worth demonstrating.
 *
 * Note that ordinary email is NOT blocked here: sendEmail() skips delivery on
 * the demo instead (see src/services/emailService.ts), so the flows stay
 * clickable and the admin email log even shows what would have been sent.
 */
export const DEMO_BLOCKED_WRITES: readonly (readonly [RegExp, string])[] = [
  // 1. account takeover / lockout
  [/^\/api\/account$/, 'changes the shared account email or password'],
  [/^\/api\/account\/2fa$/, 'would lock the shared account behind an authenticator'],
  [/^\/api\/account\/sign-out-all$/, 'signs every other visitor out'],
  [/^\/api\/admin\/users\/[^\/]+\/erase$/, 'permanently erases an account'],
  [/^\/api\/admin\/users\/[^\/]+\/reset-password$/, 'rotates a shared password'],
  // 2. reach outside the demo
  [/^\/api\/admin\/webhooks/, 'would POST from the production host to any URL'],
  // Stage automation (#1704): a rule mails and notifies people on every stage move.
  [/^\/api\/admin\/automations/, 'would mail and notify people automatically on every stage move'],
  // Nudges (#1686): an enabled rule mails people on a schedule. The dry run
  // (POST …/preview) writes nothing and stays open.
  [/^\/api\/admin\/nudges(?!\/[^\/]+\/preview$)/, 'would mail and notify people automatically'],
  // The key-owned twin (#2002). Unreachable today — the demo mints no API key
  // (/api/admin/api-keys above) — and listed anyway, because the reason is the
  // same and a demo key must never become the way round it.
  [/^\/api\/v1\/hooks/, 'would POST from the production host to any URL'],
  [/^\/api\/admin\/audit-drains/, 'would stream the audit trail from the production host to any URL'],
  [/^\/api\/admin\/api-keys/, 'mints a real API credential'],
  // The COMPANY owner's self-served key (#2006): the same credential, minted by another role.
  [/^\/api\/company\/integrations\/api-keys/, 'mints a real API credential for a company'],
  [/^\/api\/company\/integrations\/webhooks/, 'would POST from the production host to any URL'],
  [/^\/api\/source\/integrations\/api-keys/, 'mints a real API credential for a referring source'],
  [/^\/api\/source\/integrations\/webhooks/, 'would POST from the production host to any URL'],
  [/^\/api\/admin\/roster-feeds/, 'stores a real remote credential and fetches from the production host'],
  [/^\/api\/admin\/email-test$/, 'sends mail to an arbitrary address'],
  // 3. arbitrary file storage
  [/^\/api\/cv(\/|$)/, 'uploads a file'],
  [/^\/api\/avatar(\/|$)/, 'uploads a file'],
  [/^\/api\/documents(\/|$)/, 'uploads a file'],
  [/^\/api\/support\/attachments(\/|$)/, 'uploads a file'],
  [/^\/api\/admin\/organizations\/[^\/]+\/brand-mark$/, 'uploads a file every visitor then sees as the app icon'],
  [/^\/api\/announcements\/[^\/]+\/image$/, 'uploads a file'],
  [/^\/api\/companies\/[^\/]+\/logo$/, 'uploads a file'],
  [/^\/api\/mentorship\/[^\/]+\/follow-up-images$/, 'uploads a file'],
  [/^\/api\/admin\/affiliate\/data-import$/, 'bulk-imports data from an uploaded file'],
  [/^\/api\/admin\/affiliate\/settings\/landing\/assets$/, 'uploads a file every visitor then sees on the partner page'],
];

/**
 * The reason this write is refused on the demo, or null when it is allowed.
 * Returning the reason (rather than a bare boolean) lets the 403 tell the
 * visitor which of the three rules they hit instead of a generic refusal.
 */
export function demoBlockReason(pathname: string): string | null {
  for (const [pattern, why] of DEMO_BLOCKED_WRITES) {
    if (pattern.test(pathname)) return why;
  }
  return null;
}

/**
 * Credentials advertised on /demo. These are the accounts prisma/seed-demo.mjs
 * creates, and the password it uses — synthetic throughout, on the
 * @demo.example.com domain, so nothing here is a real address or a reusable
 * secret. Kept beside the block list on purpose: whoever changes what the demo
 * hands out should see what the demo refuses in the same file.
 */
export const DEMO_DOMAIN = 'demo.example.com';
export const DEMO_PASSWORD = 'DemoPass123!';

// Where the public demo lives. Linked from the landing page, the public footer
// and the feature catalogue on every NON-demo instance (the demo itself hides
// those links — it has the banner instead). One constant so they can't drift.
export const DEMO_URL = 'https://demo.interncrm.com';

/**
 * Which control sent the visitor to the demo.
 *
 * The demo is a *different origin*, so from the main site a click is an exit and
 * from the demo's own analytics it is a visitor from nowhere. The placement is
 * what lets the report answer "which of these links actually works" rather than
 * only "someone left" (#1391).
 *
 * `features` has no call site today — the feature catalogue
 * (`src/lib/features.ts`) carries a demo *card*, not a demo URL. It is named
 * here so that whoever adds that link reaches for the helper instead of pasting
 * a second URL.
 */
export type DemoLinkPlacement = 'hero' | 'cta' | 'footer' | 'features' | 'solution' | 'company';

/**
 * The campaign tagging scheme for outbound demo links.
 *
 * `utm_source=crm` — the main CRM site is the referrer, as opposed to a
 * newsletter, Show HN or a directory listing;
 * `utm_medium=cta`  — an on-site button or link, not paid or mail;
 * `utm_campaign=demo` — every route into the demo shares one campaign, so the
 * report can total them and still split by `utm_content`;
 * `utm_content=<placement>` — the individual control.
 *
 * These four values are a choice, not a standard: if the maintainer already tags
 * campaigns differently elsewhere (an existing Plausible/GA report, a
 * newsletter's links), correcting them here corrects every link in the app,
 * which is the entire reason the strings live in one object.
 */
const DEMO_UTM = {
  utm_source: 'crm',
  utm_medium: 'cta',
  utm_campaign: 'demo',
} as const;

/**
 * `DEMO_URL` tagged for one call site. Built with URLSearchParams rather than
 * string concatenation so the encoding is not ours to get wrong, and so a query
 * string added to DEMO_URL later cannot produce a second `?`.
 *
 * The demo is another host, so neither the language cookie nor the page's
 * audience travels with the visitor: `locale` keeps the language they were
 * reading in, `role` puts that role first on /demo.
 */
export function demoUrl(placement: DemoLinkPlacement, { locale, role }: { locale?: Locale | null; role?: DemoAccount['role'] } = {}): string {
  return taggedDemoUrl(DEMO_URL, placement, locale, role);
}

/**
 * The live demo of the product a page belongs to, or null where there is none
 * to link to: on the demo itself, and for the marketing product until the
 * deployment names its demo (`MARKETING_DEMO_URL`, docs/DEMO.md). Its address
 * is environment data, like every marketing host.
 */
export function liveDemoUrl(isMarketing: boolean, placement: DemoLinkPlacement, locale?: Locale | null): string | null {
  if (IS_DEMO_MODE) return null;
  if (!isMarketing) return demoUrl(placement, { locale });
  const site = configuredSite(process.env.MARKETING_DEMO_URL);
  return site && taggedDemoUrl(site, placement, locale);
}

function taggedDemoUrl(site: string, placement: DemoLinkPlacement, locale?: Locale | null, role?: DemoAccount['role']): string {
  const url = new URL(locale ? localizePath('/', locale) : '/', site);
  if (role) url.searchParams.set('role', role);
  for (const [k, v] of Object.entries(DEMO_UTM)) url.searchParams.set(k, v);
  url.searchParams.set('utm_content', placement);
  return url.toString();
}

// The demo sign-in rows. The sign-in client reads the type through a TYPE
// import (#2707): spelled out there, `'mentor'` counted as a dictionary
// namespace for scripts/i18n-scopes.mjs and shipped all of `mentor` to /auth.
export type DemoAccount = { role: 'admin' | 'mentor' | 'mentee' | 'company' | 'partner'; email: string };
export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  { role: 'admin', email: `admin.demo@${DEMO_DOMAIN}` },
  { role: 'mentor', email: `mentor.aylin@${DEMO_DOMAIN}` },
  { role: 'mentee', email: `mentee.deniz@${DEMO_DOMAIN}` },
  { role: 'company', email: `company.1@${DEMO_DOMAIN}` },
];

/** The marketing product's own people (prisma/seed-demo-marketing.mjs). Its leads are records, not logins. */
export const MARKETING_DEMO_ACCOUNTS: readonly DemoAccount[] = [
  { role: 'admin', email: `admin.marketing@${DEMO_DOMAIN}` },
  { role: 'mentor', email: `owner.lena@${DEMO_DOMAIN}` },
  { role: 'partner', email: `partner.marketing@${DEMO_DOMAIN}` },
];

/** The accounts that exist in the product this host serves. */
export function demoAccountsFor(isMarketing: boolean): readonly DemoAccount[] {
  return isMarketing ? MARKETING_DEMO_ACCOUNTS : DEMO_ACCOUNTS;
}
