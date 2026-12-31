// What a partner reads about itself in the portal (docs/affiliate-module.md, #3117).
//
// Every query is narrowed by `affiliateRowScope()` (src/lib/affiliateContractRule.ts)
// to the signed-in partner's own rows, with the partner taken from the session —
// never from the request. A row of another partner reads exactly like a row that
// does not exist (null → the page answers 404).
//
// A partner sees amounts, dates and statuses of its own customers' payments and
// commissions, and the customer's opaque reference. It never sees the payment's
// own reference (an invoice number of the product side), who entered a row, or
// another partner's anything.

import { formatServicePeriod } from '@/lib/affiliateServicePeriod';
import { customerLabel } from '@/lib/affiliateCustomerNameRule';
import { listDebts, openDebt, openRepaymentRequest } from '@/lib/affiliateDebt';
import { prisma } from '@/lib/prisma';
import { affiliateRowScope } from '@/lib/affiliateContractRule';
import { COMMISSION_STATUSES, listCommissions, type CommissionStatus } from '@/lib/affiliateCommissions';
import { parseCommissionPlan, periodIndexAt, sortPeriods, termsPlan } from '@/lib/affiliateCommissionRule';
import { loadTermPeriods } from '@/lib/affiliatePartnerTerms';
import { windowsEndingSoon, type CustomerWindow } from '@/lib/affiliateWindowNoticeRule';
import { customerWindowsByPartner, windowView } from '@/lib/affiliateCustomerWindows';
import { planTermsView } from '@/lib/affiliatePlanTerms';
import { listPayouts } from '@/lib/affiliatePayouts';
import { referralLink } from '@/lib/affiliateReferralRule';
import { trackedReferralLink } from '@/lib/affiliateClicks';
import { partnerCustomerStatuses } from '@/lib/affiliateCustomerStatus';
import { CUSTOMER_STATUSES, emptyStatusCounts, type CustomerStatus } from '@/lib/affiliateCustomerStatusRule';
import { partnerCampaigns, partnerEarnings, partnerFunnels, partnerThresholds, partnerTrend } from '@/lib/affiliateFunnel';
import { earningsPerClick } from '@/lib/affiliateTrendRule';
import { funnelFromCounts, parseFunnelPeriod } from '@/lib/affiliateFunnelRule';
import type { GatedPartner } from '@/lib/affiliateContract';

export const PORTAL_CUSTOMERS_PER_PAGE = 50;

function scopeOf(partner: GatedPartner) {
  const scope = affiliateRowScope({ role: 'AFFILIATE', orgId: partner.orgId, partnerId: partner.id });
  // AFFILIATE with a partner always has a scope; the check keeps a future change honest.
  if (!scope?.partnerId) throw new Error('affiliate scope without a partner');
  return { orgId: scope.orgId, partnerId: scope.partnerId };
}

const boundedPage = (raw: unknown) => {
  const n = Math.floor(Number(raw ?? 1));
  return Number.isFinite(n) ? Math.min(10_000, Math.max(1, n)) : 1;
};

export async function partnerSummary(partner: GatedPartner, now = new Date()) {
  const scope = scopeOf(partner);
  const [settings, org, row, customers, sums, firstDue, openDebtMinor] = await Promise.all([
    prisma.affiliateProgramSettings.findUnique({ where: { orgId: scope.orgId }, select: { referralUrl: true } }),
    prisma.organization.findUnique({ where: { id: scope.orgId }, select: { publicHost: true } }),
    prisma.affiliatePartner.findFirst({ where: { id: scope.partnerId, orgId: scope.orgId }, select: { noticeEffectiveAt: true, payoutDetailsCipher: true } }),
    prisma.affiliateCustomer.count({ where: scope }),
    prisma.affiliateCommission.groupBy({ by: ['status'], where: scope, _count: { _all: true }, _sum: { amountMinor: true } }),
    prisma.affiliateCommission.aggregate({ where: { ...scope, status: 'APPROVED' }, _min: { dueAt: true } }),
    openDebt(scope.orgId, scope.partnerId),
  ]);
  const totals = Object.fromEntries(
    COMMISSION_STATUSES.map((s) => {
      const g = sums.find((x) => x.status === s);
      return [s, { count: g?._count._all ?? 0, amountMinor: g?._sum.amountMinor ?? 0 }];
    }),
  ) as Record<CommissionStatus, { count: number; amountMinor: number }>;
  const due = firstDue._min.dueAt;
  return {
    // Something is waiting to be paid and there is no account to pay it to. A
    // SUSPENDED partner cannot change its details, so it is not asked to.
    needsPayoutDetails: !row?.payoutDetailsCipher && partner.status !== 'SUSPENDED' && totals.PENDING.amountMinor + totals.APPROVED.amountMinor > 0,
    // The day the first approved commission is due; null once that day has passed,
    // because a date behind us would promise nothing.
    nextDueAt: due && due.getTime() >= now.getTime() ? due.toISOString() : null,
    code: partner.code,
    status: partner.status,
    noticeEffectiveAt: row?.noticeEffectiveAt?.toISOString() ?? null,
    link: referralLink(settings?.referralUrl, partner.code),
    // The /r/<code> link that counts clicks (#3541); `link` stays as the old, direct one.
    trackedLink: trackedReferralLink(org?.publicHost, settings?.referralUrl, partner.code),
    customers,
    totals,
    // Owed for refunded commissions (#3475): the next payouts deduct it.
    openDebtMinor,
  };
}

/**
 * The organisation's current commission plan, read-only (#3349) — with the
 * partner's own term periods applied (#4075). The org is the
 * signed-in partner's own (from the session, never the request), so a partner reads
 * its own programme's plan and nobody else's. The plan holds only terms the partner
 * is meant to know; `plan` is null while none is saved (or a stored one no longer parses).
 */
export async function partnerPlanTerms(partner: GatedPartner, now = new Date()) {
  const scope = scopeOf(partner);
  const [settings, periodsBy] = await Promise.all([
    prisma.affiliateProgramSettings.findUnique({
      where: { orgId: scope.orgId },
      select: { plan: true, planVersion: true, planEffectiveAt: true },
    }),
    loadTermPeriods(prisma, scope.orgId, [scope.partnerId]),
  ]);
  const parsed = settings?.plan ? parseCommissionPlan(settings.plan) : null;
  if (!settings || !parsed?.ok) return { terms: null, planVersion: 0, effectiveAt: null, periods: [] };
  // The partner's own dated terms (#4075): the box shows the ones in effect today,
  // and the list says which terms each period's customers keep.
  const sorted = sortPeriods(periodsBy.get(scope.partnerId) ?? []);
  const nowIdx = periodIndexAt(sorted, now);
  return {
    terms: planTermsView(termsPlan(parsed.plan, nowIdx < 0 ? null : sorted[nowIdx])),
    planVersion: settings.planVersion,
    effectiveAt: settings.planEffectiveAt?.toISOString() ?? null,
    periods: sorted.map((p, i) => {
      const t = termsPlan(parsed.plan, p);
      return {
        from: p.effectiveFrom.toISOString().slice(0, 10),
        kind: p.kind,
        counter: p.counter,
        percentBps: t.switchAtCustomer === null ? 0 : t.percentBps,
        switchAtCustomer: t.switchAtCustomer,
        windowMonths: t.windowMonths,
        current: i === nowIdx,
      };
    }),
  };
}

/**
 * The partner's own funnel for a period and its progress towards the plan's
 * switch to a percent (#3543) — through the same aggregate the admin screens
 * read (src/lib/affiliateFunnel.ts), narrowed to this partner. `threshold` is
 * null when the plan has no threshold (the indicator is then hidden). Since
 * #3545 also the period's earnings per click, its numbers per campaign tag and
 * the monthly trend.
 */
export async function partnerFunnel(partner: GatedPartner, rawPeriod?: unknown) {
  const scope = scopeOf(partner);
  const period = parseFunnelPeriod(rawPeriod);
  const now = new Date();
  const [funnels, thresholds, earnings, campaigns, trend] = await Promise.all([
    partnerFunnels(scope.orgId, { partnerIds: [scope.partnerId], period, now }),
    partnerThresholds(scope.orgId, { partnerIds: [scope.partnerId] }),
    partnerEarnings(scope.orgId, { partnerIds: [scope.partnerId], period, now }),
    partnerCampaigns(scope.orgId, scope.partnerId, { period, now }),
    partnerTrend(scope.orgId, scope.partnerId, now),
  ]);
  const threshold = thresholds.get(scope.partnerId) ?? null;
  const funnel = funnels.get(scope.partnerId) ?? funnelFromCounts({ clicks: 0, uniqueClicks: 0 }, emptyStatusCounts());
  const earned = earnings.byPartner.get(scope.partnerId) ?? 0;
  return {
    period,
    funnel,
    threshold: threshold && { ...threshold, reachedAt: threshold.reachedAt?.toISOString() ?? null },
    // #3545: earnings per click in the period, the clicks per campaign tag and the 12-month trend.
    earnedMinor: earned,
    currency: earnings.currency,
    earningsPerClickMinor: earnings.currency ? earningsPerClick(earned, funnel.clicks) : null,
    campaigns: campaigns.rows,
    withoutCampaign: {
      clicks: Math.max(0, funnel.clicks - campaigns.tagged.clicks),
      registrations: funnel.registrations - campaigns.tagged.registrations,
      paying: funnel.paying - campaigns.tagged.paying,
      earnedMinor: earned - campaigns.tagged.earnedMinor,
    },
    trend,
  };
}

const portalWindow = windowView;

/**
 * The partner's customers' commission windows (#3557) — the shared reading
 * (src/lib/affiliateCustomerWindows.ts) for this one partner. `showColumn` is
 * false when the plan has no percent phase (there is no window to show);
 * `endingSoon` counts the windows the mail would announce within the
 * programme's lead time.
 */
async function partnerWindows(scope: { orgId: string; partnerId: string }, now = new Date()) {
  const w = await customerWindowsByPartner(scope.orgId, [scope.partnerId], now);
  const own = w.partners.get(scope.partnerId);
  if (!w.plan || !own) return { showColumn: false, windows: new Map<string, CustomerWindow>(), endingSoon: 0, leadDays: 0 };
  return {
    showColumn: true,
    windows: own.windows,
    endingSoon: windowsEndingSoon({ plan: w.plan, evaluation: own.evaluation, windows: own.windows, now, leadDays: w.leadDays }),
    leadDays: w.leadDays,
  };
}

/** The home page's warning: how many customers' commission ends within the lead time (0 = no warning). */
export async function partnerWindowsEndingSoon(partner: GatedPartner): Promise<{ count: number; leadDays: number }> {
  const w = await partnerWindows(scopeOf(partner));
  return { count: w.endingSoon, leadDays: w.leadDays };
}

const parseStatus = (raw: unknown): CustomerStatus | null =>
  (CUSTOMER_STATUSES as readonly unknown[]).includes(raw) ? (raw as CustomerStatus) : null;

/**
 * The partner's customers, newest first, each with its status (#3542), and
 * optionally only those of one status. The status moves with the clock, so it
 * is judged for all of the partner's customers by the shared helper and the
 * page is cut from that list — the filter and the funnel counts can never disagree.
 */
export async function partnerCustomers(partner: GatedPartner, opts: { page?: unknown; status?: unknown } = {}) {
  const scope = scopeOf(partner);
  const page = boundedPage(opts.page);
  const status = parseStatus(opts.status);
  const [all, windows] = await Promise.all([partnerCustomerStatuses(scope.orgId, { partnerIds: [scope.partnerId] }), partnerWindows(scope)]);
  const matching = status ? all.filter((c) => c.status === status) : all;
  const slice = matching.slice((page - 1) * PORTAL_CUSTOMERS_PER_PAGE, page * PORTAL_CUSTOMERS_PER_PAGE);
  const ids = slice.map((c) => c.id);
  const statusBy = new Map(slice.map((c) => [c.id, c.status]));
  // Earned per customer (everything but REJECTED), and the first payment day —
  // the customer's "since", whether it was entered by hand (createdAt is the
  // moment of entry, possibly back-dated) or imported — summed in SQL for this page.
  const [rows, earned, first] = ids.length
    ? await Promise.all([
        prisma.affiliateCustomer.findMany({
          where: { ...scope, id: { in: ids } },
          select: { id: true, externalRef: true, partnerLabel: true, sourceName: true, createdAt: true, _count: { select: { payments: true } } },
        }),
        prisma.affiliateCommission.groupBy({
          by: ['customerId'],
          where: { ...scope, customerId: { in: ids }, status: { not: 'REJECTED' } },
          _sum: { amountMinor: true },
        }),
        prisma.affiliatePayment.groupBy({ by: ['customerId'], where: { orgId: scope.orgId, customerId: { in: ids } }, _min: { receivedAt: true } }),
      ])
    : [[], [], []];
  const rowBy = new Map(rows.map((r) => [r.id, r]));
  const earnedBy = new Map(earned.map((e) => [e.customerId, e._sum.amountMinor ?? 0]));
  const firstBy = new Map(first.map((f) => [f.customerId, f._min.receivedAt]));
  return {
    rows: ids.flatMap((id) => {
      const r = rowBy.get(id);
      if (!r) return [];
      return [
        {
          id: r.id,
          ref: r.externalRef,
          label: customerLabel(r),
          since: (firstBy.get(r.id) ?? r.createdAt).toISOString(),
          payments: r._count.payments,
          earnedMinor: earnedBy.get(r.id) ?? 0,
          status: statusBy.get(r.id) as CustomerStatus,
          window: portalWindow(windows.windows.get(r.id)),
        },
      ];
    }),
    total: matching.length,
    status,
    showWindow: windows.showColumn,
    counts: Object.fromEntries(CUSTOMER_STATUSES.map((st) => [st, all.filter((c) => c.status === st).length])) as Record<CustomerStatus, number>,
    all: all.length,
    page,
    perPage: PORTAL_CUSTOMERS_PER_PAGE,
  };
}

export async function partnerCommissions(partner: GatedPartner, opts: { status?: unknown; page?: unknown; perPage?: number } = {}) {
  const scope = scopeOf(partner);
  const status = (COMMISSION_STATUSES as readonly unknown[]).includes(opts.status) ? (opts.status as CommissionStatus) : null;
  const result = await listCommissions(scope.orgId, { partnerId: scope.partnerId, status, page: boundedPage(opts.page), perPage: opts.perPage });
  return {
    ...result,
    status,
    // The partner's view of a row: no partner block, no payment reference.
    rows: result.rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      // 0 = a commission imported from a previous system (no plan computed it).
      planVersion: r.planVersion,
      amountMinor: r.amountMinor,
      // Before refunds reduced it, and what the customer got back (#3475).
      grossAmountMinor: r.grossAmountMinor,
      paymentRefundedMinor: r.payment.refundedMinor,
      currency: r.currency,
      status: r.status,
      accruedAt: r.accruedAt,
      dueAt: r.dueAt,
      paidAt: r.paidAt,
      customerRef: r.customerRef,
      customerLabel: r.customerLabel,
      paymentAmountMinor: r.payment.amountMinor,
      // The breakdown of the commission base when it was entered as one (#3554); both or neither.
      paymentTransactionCount: r.payment.transactionCount,
      paymentUnitPriceMinor: r.payment.unitPriceMinor,
      // The month's list price (#3845): equal to the amount when the count was priced by the list.
      paymentListAmountMinor: r.payment.listAmountMinor,
      // The month the commission counts for (#4864), `YYYY-MM`.
      servicePeriod: r.payment.servicePeriod,
    })),
  };
}

export async function partnerPayouts(partner: GatedPartner, rawPage?: unknown, perPage?: number) {
  const scope = scopeOf(partner);
  const result = await listPayouts(scope.orgId, { partnerId: scope.partnerId, page: boundedPage(rawPage), perPage });
  return { ...result, rows: result.rows.map(({ partner: _partner, ...r }) => r) };
}

/** What the partner owes, or owed, for refunded commissions (#3475), newest first. */
export async function partnerDebts(partner: GatedPartner) {
  const scope = scopeOf(partner);
  return listDebts(scope.orgId, scope.partnerId);
}

/** What the programme asks the partner to transfer back (#3475); null when nothing is. */
export async function partnerRepaymentRequest(partner: GatedPartner) {
  const scope = scopeOf(partner);
  return openRepaymentRequest(scope.orgId, scope.partnerId);
}

/** One payout with its commissions; null when it is not this partner's (the page answers 404). */
export async function partnerPayout(partner: GatedPartner, payoutId: string) {
  const scope = scopeOf(partner);
  const payout = await prisma.affiliatePayout.findFirst({
    where: { id: payoutId, ...scope },
    select: {
      id: true,
      amountMinor: true,
      deductedMinor: true,
      currency: true,
      paidAt: true,
      reference: true,
      commissions: {
        orderBy: [{ accruedAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          amountMinor: true,
          currency: true,
          accruedAt: true,
          payment: { select: { receivedAt: true, servicePeriod: true } },
          customer: { select: { externalRef: true, partnerLabel: true, sourceName: true } },
        },
      },
    },
  });
  if (!payout) return null;
  return {
    id: payout.id,
    amountMinor: payout.amountMinor,
    deductedMinor: payout.deductedMinor,
    currency: payout.currency,
    paidAt: payout.paidAt.toISOString(),
    reference: payout.reference,
    commissions: payout.commissions.map((c) => ({
      id: c.id,
      amountMinor: c.amountMinor,
      currency: c.currency,
      accruedAt: c.accruedAt.toISOString(),
      // The month the commission counts for (#4864); null for one without a payment.
      servicePeriod: c.payment ? formatServicePeriod(c.payment.servicePeriod ?? c.payment.receivedAt) : null,
      customerRef: c.customer.externalRef,
      customerLabel: customerLabel(c.customer),
    })),
  };
}
