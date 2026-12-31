// The tenant's subscription and its entitlements, read from the database
// (#1731, epic #1727). Server-only: it imports prisma. The pure plan→feature
// matrix lives in src/lib/plans.ts and stays client-safe.
//
// This is the ONE door between "what the database says a tenant bought" and
// "may this tenant use feature X". A feature check written inline at a call
// site is how a paywall leaks: the checks drift apart, one of them forgets the
// hand-granted pilot, and nobody notices until a customer either loses access
// they paid for or gets access they did not.
//
// NOTHING IS GATED YET. No existing call site reads this module — the four
// planGate call sites still read `Organization.plan` through
// src/lib/orgPlans.ts. Landing the storage, the matrix and this resolver
// without changing behaviour is deliberate (#1731); moving the gates over is a
// later task in the epic.

import type { Prisma, Subscription } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { PremiumFeature } from '@/lib/entitlementsCatalog';
import { ENTITLING_STATUSES, LEGACY_PLAN_MAP, PLANS, featuresOfEveryPlan, resolveEntitlements, type EntitlementResolution, type PlanKey } from '@/lib/plans';

export { LEGACY_PLAN_MAP } from '@/lib/plans';

// The plan a tenant gets when it has no Subscription row yet: whatever its
// legacy `Organization.plan` enum said, translated through the ONE map both
// this accessor and the deploy backfill use. An org whose plan is unreadable
// falls back to the free tier — never to a paid one.
function planKeyForLegacyPlan(plan: string | null | undefined): PlanKey {
  if (plan && plan in LEGACY_PLAN_MAP) return LEGACY_PLAN_MAP[plan as keyof typeof LEGACY_PLAN_MAP];
  return LEGACY_PLAN_MAP.FREE;
}

// The tenant's subscription, created on first read if it does not exist.
//
// Belt and braces next to prisma/backfill-org-subscription.mjs: the backfill
// gives every org that existed at deploy time a row, and this covers every org
// created AFTER it ran — a new tenant, a freshly seeded topic environment, a
// restored database — so every later billing screen may assume the row exists
// without anyone re-running a script.
//
// Safe to call concurrently: `orgId` is unique, so two racing creates end with
// one row and one caught P2002, after which the loser reads the winner's row.
//
// `db` is a transaction client when the row must be born with its org — the
// self-serve signup (#1749) creates org, admin and subscription together or
// not at all.
export async function getOrCreateSubscription(orgId: string, db: Prisma.TransactionClient = prisma): Promise<Subscription> {
  const existing = await db.subscription.findUnique({ where: { orgId } });
  if (existing) return existing;

  const org = await db.organization.findUnique({ where: { id: orgId }, select: { plan: true } });
  if (!org) throw new Error(`getOrCreateSubscription: no organization ${orgId}`);

  try {
    return await db.subscription.create({
      data: {
        orgId,
        planKey: planKeyForLegacyPlan(org.plan),
        status: 'ACTIVE',
        interval: 'MONTHLY',
      },
    });
  } catch {
    // Lost the race (or the row appeared some other way). Re-read rather than
    // reporting a failure: the only thing the caller asked for is a row, and
    // there is exactly one.
    const row = await db.subscription.findUnique({ where: { orgId } });
    if (row) return row;
    throw new Error(`getOrCreateSubscription: could not create or read a subscription for ${orgId}`);
  }
}

// Everything a tenant may use right now: its plan's features (while the
// subscription's status carries them) plus the grants that have not expired,
// with the limits that apply. Two indexed lookups plus one small collection
// read; safe on a request path.
//
// The expiry filter lives HERE, not in plans.ts, because the matrix has no
// clock on purpose. `now` is injectable so a caller (and a test) can ask the
// question as of a specific moment instead of implicitly trusting the wall.
export async function resolveOrgEntitlements(
  orgId: string | null | undefined,
  now: Date = new Date(),
): Promise<EntitlementResolution> {
  // No tenant resolves → the free tier. Not "everything": a request that
  // cannot name its org must never be the one that unlocks the paid product.
  if (!orgId) return resolveEntitlements({});

  const [org, subscription, grants] = await Promise.all([
    prisma.organization.findUnique({ where: { id: orgId }, select: { plan: true, vertical: true } }),
    prisma.subscription.findUnique({
      where: { orgId },
      select: { planKey: true, status: true },
    }),
    prisma.orgEntitlement.findMany({
      where: {
        orgId,
        // Row present = feature on, until it expires. A NULL expiresAt is a
        // permanent grant.
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      select: { feature: true },
    }),
  ]);

  const included = featuresOfEveryPlan(org?.vertical);

  // No row yet? Answer from the legacy plan enum rather than refusing — the
  // lazy create belongs to getOrCreateSubscription(), and a read should not
  // write.
  if (!subscription) {
    return resolveEntitlements({
      planKey: planKeyForLegacyPlan(org?.plan),
      status: 'ACTIVE',
      grants: grants.map((g) => g.feature),
      included,
    });
  }

  return resolveEntitlements({
    planKey: subscription.planKey,
    status: subscription.status,
    grants: grants.map((g) => g.feature),
    included,
  });
}

// May this tenant use this feature? The single question a gate should ask —
// one call, one answer, whether the feature came with the plan or was granted
// by hand.
export async function orgEntitled(
  orgId: string | null | undefined,
  feature: PremiumFeature,
  now: Date = new Date(),
): Promise<boolean> {
  const resolution = await resolveOrgEntitlements(orgId, now);
  return resolution.features.includes(feature);
}

// Every org that may use `feature` right now — the set form of orgEntitled(),
// for a job that scans many tenants (the open-position match alerts, #1733)
// and must not ask once per org. Same three sources, same order of authority:
//   • a subscription on a plan that includes the feature, in a status that
//     carries the plan;
//   • an unexpired OrgEntitlement grant for it;
//   • an org with NO subscription row yet whose legacy `Organization.plan`
//     maps to such a plan (the same fallback resolveOrgEntitlements() uses).
// Three bounded reads, whatever the number of tenants.
export async function orgIdsEntitledTo(feature: PremiumFeature, now: Date = new Date()): Promise<string[]> {
  const planKeys = PLANS.filter((p) => p.features.includes(feature)).map((p) => p.key);
  const legacyPlans = (Object.entries(LEGACY_PLAN_MAP) as [keyof typeof LEGACY_PLAN_MAP, PlanKey][])
    .filter(([, key]) => planKeys.includes(key))
    .map(([legacy]) => legacy);
  const [subscribed, granted, legacy] = await Promise.all([
    planKeys.length
      ? prisma.subscription.findMany({ where: { planKey: { in: planKeys }, status: { in: [...ENTITLING_STATUSES] } }, select: { orgId: true } })
      : Promise.resolve([]),
    prisma.orgEntitlement.findMany({
      where: { feature, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      select: { orgId: true },
    }),
    legacyPlans.length
      ? prisma.organization.findMany({ where: { subscription: null, plan: { in: legacyPlans } }, select: { id: true } })
      : Promise.resolve([]),
  ]);
  return [...new Set([...subscribed.map((r) => r.orgId), ...granted.map((r) => r.orgId), ...legacy.map((r) => r.id)])];
}
