import { prisma } from '@/lib/prisma';
import { type World, originForWorld } from '@/lib/hostWorld';
import { DEFAULT_VERTICAL } from '@/lib/verticals';
import { productNameForOrg } from '@/lib/orgBrand';
import { appOriginForOrg, appOriginsForOrgs } from '@/lib/orgLinkOrigin';

// ── Which product does this mail's link open? (#2590) ───────────────────────
//
// One person can hold two accounts under one address — an internship account and
// a marketing account — and the host they sign in on decides which product they
// are in. A link in a mail is a promise about the same thing: the recipient
// clicks it and must land in the product THEIR account lives in. A marketing
// user who receives a password-reset, invitation, RSVP or "open your dashboard"
// link that points at the internship host lands on a sign-in page for a product
// they have no account in there (or, worse, on the wrong person's tenant).
//
// So a recipient-facing origin is never read off the environment at the call
// site again. It comes from one of the resolvers below, in this order of
// preference:
//
//   appUrlFor(orgId)          one recipient whose organization the builder knows
//                             (every builder that already takes `orgId` for its
//                             brand header). The world is the org's vertical.
//   appUrlForRecipient(...)   the same, falling back to the account behind a
//                             `userId` when the caller did not pass the org — so
//                             the many existing call sites that only hand over
//                             `userId` are correct without being touched.
//   createOriginBook()        the digest / reminder crons that loop over
//                             recipients of MANY organizations. It resolves the
//                             origin PER RECIPIENT from that recipient's own
//                             `orgId`, one query per DISTINCT org per run — never
//                             one origin per batch, which would stamp whoever
//                             came first onto everybody else's mail.
//   appUrl()                  the anonymous / identity-less default (no recipient
//                             account exists yet or at all: an applicant, a
//                             guest, an operator alert). INTERNSHIP, by design.
//
// BYTE-IDENTICAL FOR INTERNSHIP. For the INTERNSHIP world every resolver returns
// exactly what `appUrl()` returned before this change — not `originForWorld()`'s
// normalised form (which also strips a trailing slash and uses the configured
// origin as its fallback) — so a single-world deployment's mail does not change
// by a byte. Only a non-default world takes the new origin.
//
// A LOOKUP THAT FAILS FAILS LOUD. These resolvers do not swallow a database
// error and fall back to the internship origin: for the links a person cannot do
// without (reset, verification, invitation) a wrong-world link is worse than a
// mail that reports itself failed, and every caller already handles a throw from
// its builder. sendEmail's footer is no exception (see there).
export function appUrl(): string {
  return process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
}

/** A world's origin. INTERNSHIP is the legacy `appUrl()` verbatim (see above). */
export function appUrlForWorld(world: World): string {
  return world === DEFAULT_VERTICAL ? appUrl() : originForWorld(world);
}

/**
 * The origin for a mail addressed to a member of this organization. A missing
 * org (`null`/`undefined`) is the default org, i.e. the internship product.
 * Exported so a sender that lives outside this file (a route building its own
 * digest, the notification worker) resolves the origin the same way.
 */
export async function appUrlFor(orgId?: string | null): Promise<string> {
  if (!orgId) return appUrl();
  // One rule for every link into a tenant's product: its explicit public host
  // (#2495), else its world's origin (#2590) — src/lib/orgLinkOrigin.ts.
  return appOriginForOrg(orgId);
}

// The origin for the account behind a user id — for the senders whose callers
// hand over a `userId` and never told us the organization. One primary-key read.
export async function appUrlForUser(userId: string | null | undefined): Promise<string> {
  if (!userId) return appUrl();
  const row = await prisma.user.findUnique({ where: { id: userId }, select: { orgId: true } });
  return appUrlFor(row?.orgId);
}

/**
 * The origin for one recipient, from whatever the builder was given.
 *
 * `orgId` wins whenever it is an ANSWER — a string, or an explicit `null` (which
 * is the default org, i.e. INTERNSHIP). Only `undefined` ("the caller did not
 * say") sends us to the account behind `userId`; with neither, the mail is
 * identity-less and gets the default origin.
 */
export async function appUrlForRecipient(orgId?: string | null, userId?: string | null): Promise<string> {
  if (orgId !== undefined) return appUrlFor(orgId);
  return appUrlForUser(userId);
}

// The product name for the same recipient `appUrlForRecipient` resolves.
export async function productNameForRecipient(orgId?: string | null, userId?: string | null): Promise<string> {
  if (orgId === undefined && userId) {
    const row = await prisma.user.findUnique({ where: { id: userId }, select: { orgId: true } });
    orgId = row?.orgId ?? null;
  }
  return productNameForOrg(orgId);
}

/**
 * Per-recipient origins for a batch (a cron pass over many people).
 *
 * `urlFor(orgId)` is async and fills lazily, one query per distinct org per book;
 * `prefetch(orgIds)` warms many at once with a single query, which is what a
 * loop over hundreds of recipients should do first (`verticalsFor` is the
 * batched form of the same read). A book is created per RUN and never kept at
 * module scope: an organization whose product an admin just changed must show
 * up correctly in the next run, exactly like the newsletter's brand cache.
 */
export function createOriginBook() {
  const origins = new Map<string, string>();
  const prefetch = async (orgIds: Iterable<string | null | undefined>): Promise<void> => {
    const missing = [...new Set([...orgIds].filter((id): id is string => !!id && !origins.has(id)))];
    if (missing.length === 0) return;
    const found = await appOriginsForOrgs(missing);
    // An organization that is not there (deleted, stale id) gets the default
    // origin — the single-org form's own fallback.
    for (const id of missing) origins.set(id, found.get(id) ?? appUrl());
  };
  const urlFor = async (orgId: string | null | undefined): Promise<string> => {
    if (!orgId) return appUrl();
    await prefetch([orgId]);
    return origins.get(orgId) ?? appUrl();
  };
  return { prefetch, urlFor };
}
