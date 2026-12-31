// Reading the programme's commissions for the admin screen (docs/affiliate-module.md,
// #3116). Every write is in src/lib/affiliatePaymentWriter.ts.

import { formatServicePeriod } from '@/lib/affiliateServicePeriod';
import { customerLabel } from '@/lib/affiliateCustomerNameRule';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { openDebt } from '@/lib/affiliateDebt';
import { refundedOf } from '@/lib/affiliateRefundRule';
import { commissionOrderBy, listDateRange, type ListQuery } from '@/lib/affiliateListQueryRule';

export const COMMISSIONS_PER_PAGE = 50;
export const COMMISSION_STATUSES = ['PENDING', 'APPROVED', 'PAID', 'REJECTED'] as const;
export type CommissionStatus = (typeof COMMISSION_STATUSES)[number];

export interface CommissionRow {
  id: string;
  kind: 'TIER' | 'PERCENT' | 'IMPORTED';
  amountMinor: number;
  /** Before refunds of the payment reduced it (#3475); null when none did. */
  grossAmountMinor: number | null;
  currency: string;
  status: CommissionStatus;
  accruedAt: string;
  dueAt: string;
  planVersion: number;
  partner: { id: string; code: string; displayName: string };
  customerRef: string;
  /** The admin-written label the partner sees (#3352); null when none. */
  customerLabel: string | null;
  payment: {
    amountMinor: number;
    transactionCount: number | null;
    unitPriceMinor: number | null;
    listAmountMinor: number | null;
    externalPaymentRef: string;
    invoiceRef: string | null;
    refundedMinor: number;
    /**
     * The month the commission counts for (#4864), `YYYY-MM`: the payment's billing
     * month, else the month it was received. Every statement names it.
     */
    servicePeriod: string;
  };
  paidAt: string | null;
  /** Why a taken-over commission is what it is (#4740); only with `withNote`, else absent. */
  calculationNote?: string | null;
}

const paymentView = ({
  refunds,
  receivedAt,
  servicePeriod,
  ...payment
}: Omit<CommissionRow['payment'], 'refundedMinor' | 'servicePeriod'> & { refunds: { amountMinor: number }[]; receivedAt: Date; servicePeriod: Date | null }): CommissionRow['payment'] => ({
  ...payment,
  refundedMinor: refundedOf({ refunds }),
  servicePeriod: formatServicePeriod(servicePeriod ?? receivedAt),
});

export async function listCommissions(
  orgId: string,
  opts: {
    status?: CommissionStatus | null;
    partnerId?: string | null;
    page?: number;
    /** The admin list's filters and sort (#3539, src/lib/affiliateListQueryRule.ts). */
    kind?: CommissionRow['kind'] | null;
    from?: string | null;
    to?: string | null;
    sort?: ListQuery['sort'];
    dir?: ListQuery['dir'];
    /** Rows per page; only the file export asks for more than a screen. */
    perPage?: number;
    /**
     * The admin screen only (#4740): carry `calculationNote`. A partner's view never
     * sets it, so the note cannot reach a partner through this list.
     */
    withNote?: boolean;
  } = {},
): Promise<{ rows: CommissionRow[]; total: number; page: number; perPage: number; totals: Record<CommissionStatus, { count: number; amountMinor: number }> }> {
  // Bounded: a huge or non-finite page would overflow Prisma's `skip`.
  const raw = Math.floor(opts.page ?? 1);
  const page = Number.isFinite(raw) ? Math.min(10_000, Math.max(1, raw)) : 1;
  const perPage = opts.perPage ?? COMMISSIONS_PER_PAGE;
  const dueAt = listDateRange({ from: opts.from ?? null, to: opts.to ?? null });
  // Every filter but the status: the totals per status are those of the filtered list.
  const scope = {
    orgId,
    ...(opts.partnerId ? { partnerId: opts.partnerId } : {}),
    ...(opts.kind ? { kind: opts.kind } : {}),
    ...(dueAt ? { dueAt } : {}),
  };
  const where = { ...scope, ...(opts.status ? { status: opts.status } : {}) };
  const [rows, total, sums] = await Promise.all([
    prisma.affiliateCommission.findMany({
      where,
      // Default: oldest due first, the order a payer works through them.
      // Built from the rule's constant table; the cast only names Prisma's type.
      orderBy: commissionOrderBy({ sort: opts.sort ?? 'due', dir: opts.dir ?? 'asc' }) as Prisma.AffiliateCommissionOrderByWithRelationInput[],
      skip: (page - 1) * perPage,
      take: perPage,
      select: {
        id: true,
        kind: true,
        amountMinor: true,
        grossAmountMinor: true,
        currency: true,
        status: true,
        accruedAt: true,
        dueAt: true,
        planVersion: true,
        paidAt: true,
        calculationNote: true,
        partner: { select: { id: true, code: true, displayName: true } },
        customer: { select: { externalRef: true, partnerLabel: true, sourceName: true } },
        payment: { select: { amountMinor: true, transactionCount: true, unitPriceMinor: true, listAmountMinor: true, externalPaymentRef: true, invoiceRef: true, receivedAt: true, servicePeriod: true, refunds: { select: { amountMinor: true } } } },
      },
    }),
    prisma.affiliateCommission.count({ where }),
    prisma.affiliateCommission.groupBy({ by: ['status'], where: scope, _count: { _all: true }, _sum: { amountMinor: true } }),
  ]);
  const totals = Object.fromEntries(
    COMMISSION_STATUSES.map((s) => {
      const g = sums.find((x) => x.status === s);
      return [s, { count: g?._count._all ?? 0, amountMinor: g?._sum.amountMinor ?? 0 }];
    }),
  ) as Record<CommissionStatus, { count: number; amountMinor: number }>;
  return {
    rows: rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      amountMinor: r.amountMinor,
      grossAmountMinor: r.grossAmountMinor,
      currency: r.currency,
      status: r.status,
      accruedAt: r.accruedAt.toISOString(),
      dueAt: r.dueAt.toISOString(),
      planVersion: r.planVersion,
      partner: r.partner,
      customerRef: r.customer.externalRef,
      customerLabel: customerLabel(r.customer),
      payment: paymentView(r.payment),
      paidAt: r.paidAt?.toISOString() ?? null,
      ...(opts.withNote ? { calculationNote: r.calculationNote } : {}),
    })),
    total,
    page,
    perPage,
    totals,
  };
}

/**
 * What a payout can take for one partner: its APPROVED commissions, oldest due
 * first, up to MAX (the writer's per-payout limit) — and the totals of ALL of
 * them, so a screen can say when it shows fewer than there are. The amount a
 * payer transfers must be the sum of the rows they actually select.
 */
export async function approvedForPayout(orgId: string, partnerId: string, max: number) {
  const where = { orgId, partnerId, status: 'APPROVED' as const };
  const [rows, all, debt] = await Promise.all([
    prisma.affiliateCommission.findMany({
      where,
      orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
      take: max,
      select: {
        id: true,
        amountMinor: true,
        currency: true,
        dueAt: true,
        customer: { select: { externalRef: true, partnerLabel: true, sourceName: true } },
        payment: { select: { externalPaymentRef: true } },
      },
    }),
    prisma.affiliateCommission.aggregate({ where, _count: { _all: true }, _sum: { amountMinor: true } }),
    openDebt(orgId, partnerId),
  ]);
  return {
    // What the partner owes for refunded commissions: a payout deducts it (#3475).
    openDebtMinor: debt,
    rows: rows.map((r) => ({
      id: r.id,
      amountMinor: r.amountMinor,
      currency: r.currency,
      dueAt: r.dueAt.toISOString(),
      customerRef: r.customer.externalRef,
      customerLabel: customerLabel(r.customer),
      payment: { externalPaymentRef: r.payment.externalPaymentRef },
    })),
    totalCount: all._count._all,
    totalAmountMinor: all._sum.amountMinor ?? 0,
  };
}
