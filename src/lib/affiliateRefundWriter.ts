// The ONE writer of customer refunds (docs/affiliate-module.md § Refunds, #3475).
//
// What a refund does to the commission is src/lib/affiliateRefundRule.ts. This file
// applies it under the partner's lock, the same lock every payment, approval and
// payout takes, in one transaction with the audit row:
//   - a commission not paid out yet is reduced or cancelled (REJECTED);
//   - for a paid one an AffiliateClawback row says what the partner owes; the paid
//     commission itself is never touched (createPayout() deducts the debt);
//   - `keepCommission` records the refund and leaves the commission, with a reason.
//
// A suspended or terminated partner's customer can get money back too, so unlike a
// payment a refund is accepted in every partner state. No plan is needed: nothing is
// recomputed here. The reconciliation reads the refunds and arrives at the same
// amount (planCommissionChanges). Every query names orgId itself.

import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { MAX_REF_LENGTH, normalizeRef } from '@/lib/affiliateCommissionSync';
import { AffiliateWriteError, lockPartner, mapPrismaError, TX_OPTIONS } from '@/lib/affiliatePaymentWriter';
import { requestFromEndedPartner } from '@/lib/affiliateDebtLedger';
import { allocateRefund, defaultRefundRef, refundableMinor, refundedOf, refundOutcome, type RefundEffect } from '@/lib/affiliateRefundRule';

export const MAX_REFUND_REASON = 500;

export interface RecordRefundInput {
  orgId: string;
  paymentId: string;
  amountMinor: number;
  refundedAt: Date;
  /** Written once per payment: the same reference again is refused as `duplicate_refund`. */
  externalRefundRef: string;
  /** The exception: the commission stays with the partner. Needs a reason. */
  keepCommission?: boolean;
  reason?: string | null;
  source: 'MANUAL' | 'API' | 'INVOICE' | 'IMPORT';
  enteredById?: string | null;
  /** Injected for tests; defaults to the wall clock. */
  now?: Date;
}

export interface RecordRefundResult {
  refundId: string;
  partnerId: string;
  effect: RefundEffect;
  /** Taken off the commission, or owed by the partner; 0 when the commission stays. */
  commissionMinor: number;
  currency: string;
  /** True when nothing of the commission is left. */
  cancelled: boolean;
}

const utcDay = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());

/** Records one refund. `tx`: a caller that already holds a transaction (a dry run). */
export async function recordAffiliateRefund(input: RecordRefundInput, tx?: Prisma.TransactionClient): Promise<RecordRefundResult> {
  const ref = normalizeRef(input.externalRefundRef);
  const reason = input.reason?.trim() || null;
  const now = input.now ?? new Date();
  if (
    !Number.isSafeInteger(input.amountMinor) ||
    input.amountMinor <= 0 ||
    ref.length === 0 ||
    ref.length > MAX_REF_LENGTH ||
    (reason !== null && reason.length > MAX_REFUND_REASON) ||
    !(input.refundedAt instanceof Date) ||
    Number.isNaN(input.refundedAt.getTime()) ||
    input.refundedAt.getTime() > now.getTime()
  ) {
    throw new AffiliateWriteError('invalid_input');
  }
  if (input.keepCommission && reason === null) throw new AffiliateWriteError('reason_required');

  // Only to choose which partner to lock: a customer never changes its partner.
  const known = await (tx ?? prisma).affiliatePayment.findFirst({
    where: { id: input.paymentId, orgId: input.orgId },
    select: { customer: { select: { partnerId: true } } },
  });
  if (!known) throw new AffiliateWriteError('payment_not_found');
  const run = (t: Prisma.TransactionClient) => writeRefund(t, { ...input, externalRefundRef: ref, reason }, known.customer.partnerId);
  try {
    return tx ? await run(tx) : await prisma.$transaction(run, TX_OPTIONS);
  } catch (e) {
    throw mapPrismaError(e);
  }
}

export interface RecordInvoiceRefundInput {
  orgId: string;
  /** The reference the payment was recorded under: the invoice number, or the payment's own id. */
  invoiceRef: string;
  /** When given, the payment must be this customer's. */
  customerExternalRef?: string;
  /** When given, the payment must be in it. */
  currency?: string;
  /** What was given back; or `remainingMinor`, what is still paid; neither = everything that is left. */
  amountMinor?: number | null;
  remainingMinor?: number | null;
  refundedAt: Date;
  /** Left out: made from the invoice and what is refunded on it by then. */
  externalRefundRef?: string;
  source: RecordRefundInput['source'];
  enteredById?: string | null;
  now?: Date;
}

/**
 * Records a refund that names an invoice (#4238: possibly paid in several parts)
 * rather than one payment: an account event or an import. Each payment made by that
 * day gives back its share, through recordAffiliateRefund(), all of them or none.
 */
export async function recordInvoiceRefund(input: RecordInvoiceRefundInput, tx?: Prisma.TransactionClient): Promise<{ partnerId: string; amountMinor: number; commissionMinor: number }> {
  const { orgId } = input;
  const invoiceRef = normalizeRef(input.invoiceRef);
  const where: Prisma.AffiliatePaymentWhereInput = {
    orgId,
    OR: [{ externalPaymentRef: invoiceRef }, { invoiceRef }],
    ...(input.customerExternalRef !== undefined ? { customer: { externalRef: input.customerExternalRef } } : {}),
  };
  const known = await (tx ?? prisma).affiliatePayment.findFirst({ where, select: { customer: { select: { partnerId: true } } } });
  if (!known) throw new AffiliateWriteError('payment_not_found');
  const { partnerId } = known.customer;

  const run = async (t: Prisma.TransactionClient) => {
    await lockPartner(t, orgId, partnerId);
    const payments = await t.affiliatePayment.findMany({
      where: { AND: [where, { customer: { partnerId } }] },
      orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }],
      select: { id: true, amountMinor: true, currency: true, receivedAt: true, refunds: { select: { amountMinor: true, externalRefundRef: true } } },
    });
    if (input.currency !== undefined && payments.some((p) => p.currency !== input.currency)) throw new AffiliateWriteError('currency_mismatch');
    const givenRef = input.externalRefundRef === undefined ? null : normalizeRef(input.externalRefundRef).toLowerCase();
    if (givenRef !== null && payments.some((p) => p.refunds.some((x) => x.externalRefundRef.toLowerCase() === givenRef))) throw new AffiliateWriteError('duplicate_refund');

    const left = (list: typeof payments) => list.map((p) => ({ id: p.id, leftMinor: refundableMinor(p.amountMinor, p.refunds) }));
    const sum = (list: typeof payments) => left(list).reduce((total, p) => total + p.leftMinor, 0);
    const amountMinor = input.amountMinor ?? sum(payments) - (input.remainingMinor ?? 0);
    // Nothing (more) was given back: said before, by this path or another.
    if (input.amountMinor == null && amountMinor <= 0) throw new AffiliateWriteError('duplicate_refund');
    const day = utcDay(input.refundedAt);
    const paidByThen = payments.filter((p) => utcDay(p.receivedAt) <= day);
    if (paidByThen.length === 0) throw new AffiliateWriteError('refund_before_payment');
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new AffiliateWriteError('invalid_input');
    if (amountMinor > sum(paidByThen)) throw new AffiliateWriteError('refund_exceeds_payment');

    const refundedBefore = payments.reduce((total, p) => total + refundedOf(p), 0);
    const externalRefundRef = input.externalRefundRef ?? defaultRefundRef(invoiceRef, String(refundedBefore + amountMinor), MAX_REF_LENGTH);
    let commissionMinor = 0;
    for (const part of allocateRefund(left(paidByThen), amountMinor)) {
      const written = await recordAffiliateRefund(
        { orgId, paymentId: part.id, amountMinor: part.amountMinor, refundedAt: input.refundedAt, externalRefundRef, source: input.source, enteredById: input.enteredById, now: input.now },
        t,
      );
      commissionMinor += written.commissionMinor;
    }
    return { partnerId, amountMinor, commissionMinor };
  };
  try {
    return tx ? await run(tx) : await prisma.$transaction(run, TX_OPTIONS);
  } catch (e) {
    throw mapPrismaError(e);
  }
}

async function writeRefund(tx: Prisma.TransactionClient, input: RecordRefundInput & { reason: string | null }, partnerId: string): Promise<RecordRefundResult> {
  const { orgId } = input;
  const partner = await lockPartner(tx, orgId, partnerId);
  const payment = await tx.affiliatePayment.findFirst({
    where: { id: input.paymentId, orgId, customer: { partnerId } },
    select: {
      id: true,
      amountMinor: true,
      currency: true,
      receivedAt: true,
      refunds: { select: { amountMinor: true, effect: true, commissionMinor: true, externalRefundRef: true } },
      commission: { select: { id: true, status: true, amountMinor: true, grossAmountMinor: true } },
    },
  });
  if (!payment) throw new AffiliateWriteError('payment_not_found');
  const same = input.externalRefundRef.toLowerCase();
  if (payment.refunds.some((r) => r.externalRefundRef.toLowerCase() === same)) throw new AffiliateWriteError('duplicate_refund');
  if (input.amountMinor > refundableMinor(payment.amountMinor, payment.refunds)) throw new AffiliateWriteError('refund_exceeds_payment');
  if (utcDay(input.refundedAt) < utcDay(payment.receivedAt)) throw new AffiliateWriteError('refund_before_payment');

  const commission = payment.commission;
  const outcome = refundOutcome(
    { paymentMinor: payment.amountMinor, refunds: payment.refunds, commission },
    { amountMinor: input.amountMinor, keepCommission: input.keepCommission ?? false },
  );

  const refund = await tx.affiliateRefund.create({
    data: {
      orgId,
      paymentId: payment.id,
      amountMinor: input.amountMinor,
      currency: payment.currency,
      refundedAt: input.refundedAt,
      externalRefundRef: input.externalRefundRef,
      effect: outcome.effect,
      commissionMinor: outcome.commissionMinor,
      reason: input.reason,
      source: input.source,
      enteredById: input.enteredById ?? null,
    },
    select: { id: true },
  });
  if (outcome.commission && commission) {
    const { amountMinor, grossAmountMinor, cancelled } = outcome.commission;
    // Guarded: only the unpaid state it was read in, which the partner lock keeps still.
    const { count } = await tx.affiliateCommission.updateMany({
      where: { id: commission.id, orgId, status: commission.status },
      data: { amountMinor, grossAmountMinor, ...(cancelled ? { status: 'REJECTED' as const } : {}) },
    });
    if (count !== 1) throw new AffiliateWriteError('conflict');
  }
  if (outcome.effect === 'CLAWBACK' && outcome.commissionMinor > 0) {
    await tx.affiliateClawback.create({
      data: { orgId, partnerId, refundId: refund.id, amountMinor: outcome.commissionMinor, openMinor: outcome.commissionMinor, currency: payment.currency },
    });
  }
  if (outcome.effect === 'CLAWBACK' && partner.status === 'TERMINATED') await requestFromEndedPartner(tx, orgId, partnerId, input.enteredById ?? null);
  await tx.auditLog.create({
    data: {
      orgId,
      actorId: input.enteredById ?? 'system',
      action: 'affiliate.refund.record',
      targetId: payment.id,
      detail: JSON.stringify({
        refundId: refund.id,
        partnerId,
        amountMinor: input.amountMinor,
        currency: payment.currency,
        effect: outcome.effect,
        commissionMinor: outcome.commissionMinor,
        ...(outcome.commission?.cancelled ? { cancelled: true } : {}),
        ...(input.reason ? { reason: input.reason } : {}),
        source: input.source,
      }),
    },
  });
  return {
    refundId: refund.id,
    partnerId,
    effect: outcome.effect,
    commissionMinor: outcome.commissionMinor,
    currency: payment.currency,
    cancelled: outcome.commission?.cancelled ?? false,
  };
}
