// What a partner owes for refunded commissions, inside a transaction that already
// holds the partner's lock (docs/affiliate-module.md § Refunds, #3475). The payout,
// a repayment and a write-off all settle debt through settleDebts(), so an open
// repayment request always follows what is really owed.

import type { Prisma } from '@prisma/client';
import { allocateSettlement, REPAYMENT_DAYS, requestOpenAfter, uncoveredDebt } from '@/lib/affiliateRefundRule';

type Tx = Prisma.TransactionClient;

export interface OpenDebt {
  id: string;
  openMinor: number;
  currency: string;
}

/** The partner's open debts in one currency (left out: the oldest debt's), oldest first. */
export async function openDebts(tx: Tx, orgId: string, partnerId: string, currency?: string): Promise<OpenDebt[]> {
  const rows = await tx.affiliateClawback.findMany({
    where: { orgId, partnerId, openMinor: { gt: 0 }, ...(currency ? { currency } : {}) },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, openMinor: true, currency: true },
  });
  return rows.filter((r) => r.currency === rows[0].currency);
}

export const debtSum = (debts: readonly OpenDebt[]): number => debts.reduce((sum, d) => sum + d.openMinor, 0);

export const openRequest = (tx: Tx, orgId: string, partnerId: string) =>
  tx.affiliateRepaymentRequest.findFirst({ where: { orgId, partnerId, closedAt: null }, select: { id: true, amountMinor: true, openMinor: true, currency: true, dueAt: true } });

export interface SettleInput {
  orgId: string;
  partnerId: string;
  debts: readonly OpenDebt[];
  amountMinor: number;
  kind: 'PAYOUT' | 'REPAYMENT' | 'WRITE_OFF';
  payoutId?: string;
  repaymentId?: string;
  actorId: string;
}

/** Settles the oldest debts first. False when a debt was not in the state read: roll back. */
export async function settleDebts(tx: Tx, input: SettleInput): Promise<boolean> {
  const { orgId, partnerId, debts, amountMinor, kind } = input;
  if (amountMinor === 0) return true;
  for (const part of allocateSettlement(debts, amountMinor)) {
    const { count } = await tx.affiliateClawback.updateMany({
      where: { id: part.id, orgId, openMinor: { gte: part.amountMinor } },
      data: { openMinor: { decrement: part.amountMinor } },
    });
    if (count !== 1) return false;
    await tx.affiliateClawbackSettlement.create({
      data: { orgId, clawbackId: part.id, kind, amountMinor: part.amountMinor, payoutId: input.payoutId ?? null, repaymentId: input.repaymentId ?? null, createdById: input.actorId },
    });
  }
  const request = await openRequest(tx, orgId, partnerId);
  if (request && request.currency === debts[0]?.currency) {
    const openMinor = requestOpenAfter(request.openMinor, kind === 'REPAYMENT' ? amountMinor : 0, debtSum(debts) - amountMinor);
    if (openMinor !== request.openMinor) {
      await tx.affiliateRepaymentRequest.updateMany({ where: { id: request.id, orgId }, data: { openMinor, ...(openMinor === 0 ? { closedAt: new Date() } : {}) } });
    }
  }
  return true;
}

/**
 * An ended partner's debt becomes a repayment request by itself, as far as its
 * approved commissions do not cover it. An open request grows by what is missing
 * and gets a new day. Nobody is mailed: only a request an admin makes is.
 */
export async function requestFromEndedPartner(tx: Tx, orgId: string, partnerId: string, actorId: string | null): Promise<void> {
  const debts = await openDebts(tx, orgId, partnerId);
  if (debts.length === 0) return;
  const { currency } = debts[0];
  const approved = await tx.affiliateCommission.aggregate({ where: { orgId, partnerId, status: 'APPROVED', currency }, _sum: { amountMinor: true } });
  const request = await openRequest(tx, orgId, partnerId);
  const missing = uncoveredDebt(debtSum(debts), approved._sum.amountMinor ?? 0, request?.openMinor ?? 0);
  if (missing === 0) return;
  const now = new Date();
  const dueAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + REPAYMENT_DAYS));
  const row = request
    ? await tx.affiliateRepaymentRequest.update({
        where: { id: request.id, orgId },
        data: { amountMinor: request.amountMinor + missing, openMinor: request.openMinor + missing, dueAt: request.dueAt > dueAt ? request.dueAt : dueAt },
        select: { id: true, openMinor: true },
      })
    : await tx.affiliateRepaymentRequest.create({
        data: { orgId, partnerId, amountMinor: missing, openMinor: missing, currency, dueAt },
        select: { id: true, openMinor: true },
      });
  await tx.auditLog.create({
    data: {
      orgId,
      actorId: actorId ?? 'system',
      action: 'affiliate.repayment.request',
      targetId: partnerId,
      detail: JSON.stringify({ requestId: row.id, amountMinor: row.openMinor, currency, automatic: true }),
    },
  });
}
