// A partner's funnel and threshold progress — the ONE server-side aggregate the
// partner portal (#3543) and the admin screens (#3544) read, so both show the
// same numbers (docs/affiliate-module.md, "The funnel"). The rules are pure in
// src/lib/affiliateFunnelRule.ts; the statuses come from
// `partnerCustomerStatusCounts()` (src/lib/affiliateCustomerStatus.ts) and the
// paying-customer ordinal from the commission engine's `evaluatePartner()`.
//
// Every query names `orgId` explicitly; a partner id of another org counts
// nothing. A fixed number of queries whatever the number of partners.

import { loadTermPeriods } from '@/lib/affiliatePartnerTerms';
import { prisma } from '@/lib/prisma';
import { evaluatePartner, parseCommissionPlan } from '@/lib/affiliateCommissionRule';
import { emptyStatusCounts } from '@/lib/affiliateCustomerStatusRule';
import { partnerCustomerStatusCounts, partnerCustomerStatuses } from '@/lib/affiliateCustomerStatus';
import { buildTrend, trendStart, type TrendMonth } from '@/lib/affiliateTrendRule';
import {
  foldCampaigns,
  funnelFromCounts,
  periodStart,
  thresholdProgress,
  type Funnel,
  type FunnelPeriod,
  type ThresholdProgress,
} from '@/lib/affiliateFunnelRule';

/**
 * The funnel per partner of `orgId` for `period`. `partnerIds` narrows to those
 * partners (the portal passes its own one, and gets an all-zero funnel when it
 * has nothing yet); omitted, every partner with a click or a customer.
 */
export async function partnerFunnels(
  orgId: string,
  options: { partnerIds?: string[]; period: FunnelPeriod; now?: Date },
): Promise<Map<string, Funnel>> {
  const now = options.now ?? new Date();
  const from = periodStart(options.period, now);
  const partnerFilter = options.partnerIds ? { partnerId: { in: options.partnerIds } } : {};
  const [clickRows, statusCounts] = await Promise.all([
    options.partnerIds?.length === 0
      ? []
      : prisma.affiliateClickDaily.groupBy({
          by: ['partnerId'],
          where: { orgId, ...partnerFilter, ...(from ? { day: { gte: from } } : {}) },
          _sum: { clicks: true, uniqueClicks: true },
        }),
    partnerCustomerStatusCounts(orgId, { partnerIds: options.partnerIds, registeredFrom: from, now }),
  ]);
  const clicks = new Map(clickRows.map((r) => [r.partnerId, { clicks: r._sum.clicks ?? 0, uniqueClicks: r._sum.uniqueClicks ?? 0 }]));
  const ids = new Set([...(options.partnerIds ?? []), ...clicks.keys(), ...statusCounts.keys()]);
  const result = new Map<string, Funnel>();
  for (const id of ids) {
    result.set(id, funnelFromCounts(clicks.get(id) ?? { clicks: 0, uniqueClicks: 0 }, statusCounts.get(id) ?? emptyStatusCounts()));
  }
  return result;
}

/**
 * Progress towards the plan's switch to a percent, per partner of `orgId`,
 * under the organisation's CURRENT plan — the same evaluation the payment
 * writer runs, so "7 / 10" is the engine's seventh customer. The map is empty
 * when the plan has no threshold (the indicator is then not shown at all).
 */
export async function partnerThresholds(
  orgId: string,
  options: { partnerIds?: string[]; now?: Date } = {},
): Promise<Map<string, ThresholdProgress>> {
  const result = new Map<string, ThresholdProgress>();
  const now = options.now ?? new Date();
  if (options.partnerIds?.length === 0) return result;
  const settings = await prisma.affiliateProgramSettings.findUnique({ where: { orgId }, select: { plan: true } });
  const parsed = settings?.plan ? parseCommissionPlan(settings.plan) : null;
  const plan = parsed?.ok ? parsed.plan : null;
  if (!plan) return result;

  const idFilter = options.partnerIds ? { id: { in: options.partnerIds } } : {};
  const [partners, payments, periodsBy] = await Promise.all([
    prisma.affiliatePartner.findMany({ where: { orgId, ...idFilter }, select: { id: true, noticeEffectiveAt: true } }),
    prisma.affiliatePayment.findMany({
      where: { orgId, ...(options.partnerIds ? { customer: { partnerId: { in: options.partnerIds } } } : {}) },
      select: { id: true, customerId: true, amountMinor: true, currency: true, receivedAt: true, servicePeriod: true, customer: { select: { partnerId: true } } },
    }),
    loadTermPeriods(prisma, orgId, options.partnerIds),
  ]);
  const byPartner = new Map<string, typeof payments>();
  for (const p of payments) {
    const list = byPartner.get(p.customer.partnerId);
    if (list) list.push(p);
    else byPartner.set(p.customer.partnerId, [p]);
  }
  for (const partner of partners) {
    const evaluation = evaluatePartner(plan, { noticeEffectiveAt: partner.noticeEffectiveAt, termPeriods: periodsBy.get(partner.id), now }, byPartner.get(partner.id) ?? []);
    // The threshold a new customer counts towards: the partner's current terms (#4075).
    const progress = thresholdProgress(evaluation.current.plan, evaluation.current.paying, evaluation.switchedAt);
    if (progress) result.set(partner.id, progress);
  }
  return result;
}

/**
 * Commission earned per partner of `orgId` in `period`, in minor units of the
 * plan's currency (#3545) — the numerator of the earnings per click. A
 * commission counts by `accruedAt` (its payment's date) in any status but
 * REJECTED: pending and approved money is earned, a rejected row never was.
 * Without a valid plan there is no currency and nothing has been earned
 * (commission is only ever written under a plan): `currency` is null.
 */
export async function partnerEarnings(
  orgId: string,
  options: { partnerIds?: string[]; period: FunnelPeriod; now?: Date },
): Promise<{ currency: string | null; byPartner: Map<string, number> }> {
  const settings = await prisma.affiliateProgramSettings.findUnique({ where: { orgId }, select: { plan: true } });
  const parsed = settings?.plan ? parseCommissionPlan(settings.plan) : null;
  const currency = parsed?.ok ? parsed.plan.currency : null;
  if (!currency || options.partnerIds?.length === 0) return { currency, byPartner: new Map() };
  const from = periodStart(options.period, options.now ?? new Date());
  const rows = await prisma.affiliateCommission.groupBy({
    by: ['partnerId'],
    where: {
      orgId,
      ...(options.partnerIds ? { partnerId: { in: options.partnerIds } } : {}),
      status: { not: 'REJECTED' },
      currency,
      ...(from ? { accruedAt: { gte: from } } : {}),
    },
    _sum: { amountMinor: true },
  });
  return { currency, byPartner: new Map(rows.map((r) => [r.partnerId, r._sum.amountMinor ?? 0])) };
}

/**
 * One partner's monthly trend over the last `TREND_MONTHS` UTC months (#3545):
 * clicks, registrations and paying customers, by the funnel's definitions —
 * the statuses come from the same `partnerCustomerStatuses()` the funnel folds.
 */
export async function partnerTrend(orgId: string, partnerId: string, now: Date = new Date()): Promise<TrendMonth[]> {
  const from = trendStart(now);
  const [clickDays, customers] = await Promise.all([
    prisma.affiliateClickDaily.findMany({ where: { orgId, partnerId, day: { gte: from } }, select: { day: true, clicks: true } }),
    partnerCustomerStatuses(orgId, { partnerIds: [partnerId], registeredFrom: from, now }),
  ]);
  return buildTrend(
    now,
    clickDays,
    customers.map((c) => ({ createdAt: c.createdAt, paying: c.status === 'ACTIVE' || c.status === 'PASSIVE' })),
  );
}

/**
 * One partner's campaign table for `period` (#3545): clicks per tag, and since
 * #3735 the registrations, paying customers and commission of the customers whose
 * account event carried the tag. `foldCampaigns()` is the rule.
 */
export async function partnerCampaigns(orgId: string, partnerId: string, options: { period: FunnelPeriod; now?: Date }) {
  const now = options.now ?? new Date();
  const from = periodStart(options.period, now);
  const [clicks, customers, settings] = await Promise.all([
    prisma.affiliateClickCampaignDaily.groupBy({
      by: ['campaign'],
      where: { orgId, partnerId, ...(from ? { day: { gte: from } } : {}) },
      _sum: { clicks: true, uniqueClicks: true },
    }),
    partnerCustomerStatuses(orgId, { partnerIds: [partnerId], registeredFrom: from, now }),
    prisma.affiliateProgramSettings.findUnique({ where: { orgId }, select: { plan: true } }),
  ]);
  const parsed = settings?.plan ? parseCommissionPlan(settings.plan) : null;
  // The same rows `partnerEarnings()` sums, split by the customer's campaign.
  const commissions = parsed?.ok
    ? await prisma.affiliateCommission.findMany({
        where: {
          orgId,
          partnerId,
          status: { not: 'REJECTED' },
          currency: parsed.plan.currency,
          customer: { campaign: { not: null } },
          ...(from ? { accruedAt: { gte: from } } : {}),
        },
        select: { amountMinor: true, customer: { select: { campaign: true } } },
      })
    : [];
  return foldCampaigns({
    clicks: clicks.map((r) => ({ campaign: r.campaign, clicks: r._sum.clicks ?? 0, uniqueClicks: r._sum.uniqueClicks ?? 0 })),
    customers,
    earned: commissions.map((c) => ({ campaign: c.customer.campaign, amountMinor: c.amountMinor })),
  });
}
