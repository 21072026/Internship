// The admin's actions on what a partner owes for refunded commissions
// (docs/affiliate-module.md § Refunds, #3475): ask for it back, withdraw that,
// record the partner's transfer, or give the debt up. Each runs under the partner's
// lock in one transaction with its audit row; a debt row is settled, never deleted.
// Every query names orgId itself.

import { prisma } from '@/lib/prisma';
import { MAX_REF_LENGTH, normalizeRef } from '@/lib/affiliateCommissionSync';
import { debtSum, openDebts, openRequest, settleDebts, type OpenDebt } from '@/lib/affiliateDebtLedger';
import { AffiliateWriteError, lockPartner, mapPrismaError, TX_OPTIONS } from '@/lib/affiliatePaymentWriter';
import type { Prisma } from '@prisma/client';

export const MAX_INSTRUCTIONS = 500;
export const MAX_WRITE_OFF_REASON = 500;

const validDay = (d: Date) => d instanceof Date && !Number.isNaN(d.getTime());
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;

/** Runs `write` under the partner's lock, with the debts that are open. */
async function withDebts<T>(orgId: string, partnerId: string, write: (tx: Prisma.TransactionClient, debts: OpenDebt[]) => Promise<T>): Promise<T> {
  try {
    return await prisma.$transaction(async (tx) => {
      await lockPartner(tx, orgId, partnerId);
      const debts = await openDebts(tx, orgId, partnerId);
      if (debts.length === 0) throw new AffiliateWriteError('no_open_debt');
      return write(tx, debts);
    }, TX_OPTIONS);
  } catch (e) {
    throw mapPrismaError(e);
  }
}

const audit = (tx: Prisma.TransactionClient, orgId: string, actorId: string, action: string, partnerId: string, detail: object) =>
  tx.auditLog.create({ data: { orgId, actorId, action, targetId: partnerId, detail: JSON.stringify(detail) } });

/** Asks the partner to transfer (part of) the debt back until `dueAt`. One open request per partner. */
export async function requestRepayment(
  orgId: string,
  partnerId: string,
  input: { amountMinor: number; dueAt: Date; instructions?: string | null; today: Date },
  actorId: string,
): Promise<{ requestId: string }> {
  const instructions = input.instructions?.trim() || null;
  if (!positive(input.amountMinor) || !validDay(input.dueAt) || input.dueAt < input.today || (instructions?.length ?? 0) > MAX_INSTRUCTIONS) throw new AffiliateWriteError('invalid_input');
  return withDebts(orgId, partnerId, async (tx, debts) => {
    if (await openRequest(tx, orgId, partnerId)) throw new AffiliateWriteError('request_exists');
    if (input.amountMinor > debtSum(debts)) throw new AffiliateWriteError('repayment_exceeds_debt');
    const { currency } = debts[0];
    const { id } = await tx.affiliateRepaymentRequest.create({
      data: { orgId, partnerId, amountMinor: input.amountMinor, openMinor: input.amountMinor, currency, dueAt: input.dueAt, instructions, createdById: actorId },
      select: { id: true },
    });
    await audit(tx, orgId, actorId, 'affiliate.repayment.request', partnerId, { requestId: id, amountMinor: input.amountMinor, currency, dueOn: input.dueAt.toISOString().slice(0, 10) });
    return { requestId: id };
  });
}

/** Withdraws the open request; the debt stays and payouts keep deducting it. */
export async function withdrawRepaymentRequest(orgId: string, partnerId: string, actorId: string): Promise<void> {
  await withDebts(orgId, partnerId, async (tx) => {
    const request = await openRequest(tx, orgId, partnerId);
    if (!request) throw new AffiliateWriteError('request_not_found');
    await tx.affiliateRepaymentRequest.updateMany({ where: { id: request.id, orgId }, data: { closedAt: new Date() } });
    await audit(tx, orgId, actorId, 'affiliate.repayment.withdraw', partnerId, { requestId: request.id, openMinor: request.openMinor, currency: request.currency });
  });
}

/** Records a transfer from the partner. Part of the debt is fine, more than it is not. */
export async function recordRepayment(
  orgId: string,
  partnerId: string,
  input: { amountMinor: number; receivedAt: Date; bankReference: string; now?: Date },
  actorId: string,
): Promise<{ repaymentId: string; openMinor: number; currency: string }> {
  const bankReference = normalizeRef(input.bankReference);
  const now = input.now ?? new Date();
  if (!positive(input.amountMinor) || !validDay(input.receivedAt) || input.receivedAt > now || bankReference.length === 0 || bankReference.length > MAX_REF_LENGTH) {
    throw new AffiliateWriteError('invalid_input');
  }
  const { amountMinor, receivedAt } = input;
  return withDebts(orgId, partnerId, async (tx, debts) => {
    if (await tx.affiliateRepayment.findFirst({ where: { orgId, partnerId, amountMinor, receivedAt, bankReference }, select: { id: true } })) {
      throw new AffiliateWriteError('duplicate_repayment');
    }
    const debt = debtSum(debts);
    if (amountMinor > debt) throw new AffiliateWriteError('repayment_exceeds_debt');
    const { currency } = debts[0];
    const { id } = await tx.affiliateRepayment.create({ data: { orgId, partnerId, amountMinor, currency, receivedAt, bankReference, createdById: actorId }, select: { id: true } });
    if (!(await settleDebts(tx, { orgId, partnerId, debts, amountMinor, kind: 'REPAYMENT', repaymentId: id, actorId }))) throw new AffiliateWriteError('conflict');
    await audit(tx, orgId, actorId, 'affiliate.repayment.record', partnerId, { repaymentId: id, amountMinor, currency, openMinor: debt - amountMinor });
    return { repaymentId: id, openMinor: debt - amountMinor, currency };
  });
}

/** Closes all that is open as uncollectable. `amountMinor` is what the admin saw: another amount by now is refused. */
export async function writeOffDebt(orgId: string, partnerId: string, input: { amountMinor: number; reason: string }, actorId: string): Promise<{ amountMinor: number; currency: string }> {
  const reason = input.reason.trim();
  if (reason.length === 0) throw new AffiliateWriteError('reason_required');
  if (reason.length > MAX_WRITE_OFF_REASON) throw new AffiliateWriteError('invalid_input');
  return withDebts(orgId, partnerId, async (tx, debts) => {
    const amountMinor = debtSum(debts);
    if (amountMinor !== input.amountMinor) throw new AffiliateWriteError('conflict');
    if (!(await settleDebts(tx, { orgId, partnerId, debts, amountMinor, kind: 'WRITE_OFF', actorId }))) throw new AffiliateWriteError('conflict');
    const { currency } = debts[0];
    await audit(tx, orgId, actorId, 'affiliate.debt.write_off', partnerId, { amountMinor, currency, reason });
    return { amountMinor, currency };
  });
}
