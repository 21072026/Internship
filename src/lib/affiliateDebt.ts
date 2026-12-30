// Reading what partners owe for refunded commissions (docs/affiliate-module.md
// § Refunds, #3475). Written by src/lib/affiliateRefundWriter.ts (a debt) and
// src/lib/affiliateDebtLedger.ts (its settlement and the repayment request) — never here.

import { customerLabel } from '@/lib/affiliateCustomerNameRule';
import { prisma } from '@/lib/prisma';

/** The partner's open debt in minor units; 0 when nothing is owed. */
export async function openDebt(orgId: string, partnerId: string): Promise<number> {
  const sum = await prisma.affiliateClawback.aggregate({ where: { orgId, partnerId, openMinor: { gt: 0 } }, _sum: { openMinor: true } });
  return sum._sum.openMinor ?? 0;
}

export interface DebtRow {
  id: string;
  /** The day the customer got the money back. */
  refundedAt: string;
  customerRef: string;
  customerLabel: string | null;
  amountMinor: number;
  openMinor: number;
  currency: string;
}

const MAX_DEBTS = 200;

/** One partner's debts, newest first, the settled ones included. */
export async function listDebts(orgId: string, partnerId: string): Promise<DebtRow[]> {
  const rows = await prisma.affiliateClawback.findMany({
    where: { orgId, partnerId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: MAX_DEBTS,
    select: {
      id: true,
      amountMinor: true,
      openMinor: true,
      currency: true,
      refund: { select: { refundedAt: true, payment: { select: { customer: { select: { externalRef: true, partnerLabel: true, sourceName: true } } } } } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    refundedAt: r.refund.refundedAt.toISOString(),
    customerRef: r.refund.payment.customer.externalRef,
    customerLabel: customerLabel(r.refund.payment.customer),
    amountMinor: r.amountMinor,
    openMinor: r.openMinor,
    currency: r.currency,
  }));
}

export interface RepaymentRequestView {
  amountMinor: number;
  openMinor: number;
  currency: string;
  requestedAt: string;
  dueAt: string;
  /** From the day AFTER the due day (UTC, as every screen prints it). */
  overdue: boolean;
  instructions: string | null;
}

const REQUEST_SELECT = { amountMinor: true, openMinor: true, currency: true, requestedAt: true, dueAt: true, instructions: true } as const;

export const utcToday = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

function requestView(r: { amountMinor: number; openMinor: number; currency: string; requestedAt: Date; dueAt: Date; instructions: string | null }): RepaymentRequestView {
  return { ...r, requestedAt: r.requestedAt.toISOString(), dueAt: r.dueAt.toISOString(), overdue: r.dueAt < utcToday() };
}

/** What the partner is asked to transfer back; null when nothing is. */
export async function openRepaymentRequest(orgId: string, partnerId: string): Promise<RepaymentRequestView | null> {
  const row = await prisma.affiliateRepaymentRequest.findFirst({ where: { orgId, partnerId, closedAt: null }, select: REQUEST_SELECT });
  return row && requestView(row);
}

export interface DebtorRow {
  partner: { id: string; code: string; displayName: string; status: 'ACTIVE' | 'SUSPENDED' | 'TERMINATED' };
  openMinor: number;
  currency: string;
  request: RepaymentRequestView | null;
}

export interface RepaymentRow {
  id: string;
  partner: { displayName: string };
  amountMinor: number;
  currency: string;
  receivedAt: string;
  bankReference: string;
}

/** Partners shown at most, the highest debt first; repayments, the latest first. */
const MAX_DEBTORS = 200;
const MAX_REPAYMENTS = 50;

/** The programme's open debts per partner with their requests, and the latest repayments. */
export async function debtBoard(orgId: string): Promise<{ debtors: DebtorRow[]; repayments: RepaymentRow[] }> {
  const [sums, repayments] = await Promise.all([
    prisma.affiliateClawback.groupBy({ by: ['partnerId', 'currency'], where: { orgId, openMinor: { gt: 0 } }, _sum: { openMinor: true }, orderBy: { _sum: { openMinor: 'desc' } }, take: MAX_DEBTORS }),
    prisma.affiliateRepayment.findMany({
      where: { orgId },
      orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
      take: MAX_REPAYMENTS,
      select: { id: true, amountMinor: true, currency: true, receivedAt: true, bankReference: true, partner: { select: { displayName: true } } },
    }),
  ]);
  const partners = await prisma.affiliatePartner.findMany({
    where: { orgId, id: { in: sums.map((s) => s.partnerId) } },
    select: { id: true, code: true, displayName: true, status: true, repaymentRequests: { where: { closedAt: null }, select: REQUEST_SELECT, take: 1 } },
  });
  const byId = new Map(partners.map((p) => [p.id, p]));
  return {
    debtors: sums.flatMap((s) => {
      const p = byId.get(s.partnerId);
      if (!p) return [];
      const { repaymentRequests, ...partner } = p;
      return [{ partner, openMinor: s._sum.openMinor ?? 0, currency: s.currency, request: repaymentRequests[0] ? requestView(repaymentRequests[0]) : null }];
    }),
    repayments: repayments.map((r) => ({ ...r, receivedAt: r.receivedAt.toISOString() })),
  };
}
