// What a refund does to a commission (docs/affiliate-module.md § Refunds, #3475) —
// PURE and dependency-free (scripts/test/affiliate-refund-rule.test.mjs).
//
// Decided by the programme's owner: money a customer gets back takes its share of
// the commission with it, one-off and percent commissions alike (40 of 100 € back
// = 40 % of the commission).
//   - Not paid out yet: the commission is reduced, or cancelled when nothing of the
//     payment is left.
//   - Already paid out: that commission stays as it is; the partner owes the share,
//     and it is deducted from the next payouts.
//   - The admin's exception: the refund is recorded, the commission stays.
//
// Shares are always computed on the refunds' running total, never refund by refund,
// so ten small refunds take exactly what one big refund takes.

export type RefundEffect = 'REDUCED' | 'CLAWBACK' | 'KEPT';

/** `part` of `whole`, applied to `amount`, rounded half up. The whole or more: all of it. */
export function refundedShare(amount: number, part: number, whole: number): number {
  if (part <= 0 || amount <= 0) return 0;
  if (part >= whole) return amount;
  // Both factors can be near 2^31: their product needs more than a double holds.
  return Number((BigInt(amount) * BigInt(part) * BigInt(2) + BigInt(whole)) / (BigInt(2) * BigInt(whole)));
}

export interface RefundFacts {
  paymentMinor: number;
  /** The payment's earlier refunds. */
  refunds: readonly { amountMinor: number; effect: RefundEffect; commissionMinor: number }[];
  /** The payment's commission; null when it has none. */
  commission: { status: 'PENDING' | 'APPROVED' | 'PAID' | 'REJECTED'; amountMinor: number; grossAmountMinor: number | null } | null;
}

export interface RefundOutcome {
  effect: RefundEffect;
  /** What this refund takes off the commission (REDUCED) or adds to the partner's debt (CLAWBACK). */
  commissionMinor: number;
  /** The unpaid commission as it is to be stored; null when it does not change. */
  commission: { amountMinor: number; grossAmountMinor: number; cancelled: boolean } | null;
}

/** What the customer got back on a payment read with its refunds. */
export const refundedOf = (payment: { refunds: readonly { amountMinor: number }[] }): number => payment.refunds.reduce((sum, r) => sum + r.amountMinor, 0);

/** What is left of a payment to refund. */
export function refundableMinor(paymentMinor: number, refunds: readonly { amountMinor: number }[]): number {
  return Math.max(0, paymentMinor - refundedOf({ refunds }));
}

const sumOf = (refunds: RefundFacts['refunds'], effect: RefundEffect) => refunds.filter((r) => r.effect === effect).reduce((sum, r) => sum + r.amountMinor, 0);

/** The caller has checked that `amountMinor` is within what is left to refund. */
export function refundOutcome(facts: RefundFacts, refund: { amountMinor: number; keepCommission: boolean }): RefundOutcome {
  if (refund.keepCommission) return { effect: 'KEPT', commissionMinor: 0, commission: null };
  const reducedBefore = sumOf(facts.refunds, 'REDUCED');
  const c = facts.commission;

  if (c?.status === 'PAID') {
    // The commission that was paid belongs to what was left of the payment then.
    const paidFor = facts.paymentMinor - reducedBefore;
    const owedBefore = facts.refunds.filter((r) => r.effect === 'CLAWBACK').reduce((sum, r) => sum + r.commissionMinor, 0);
    const owed = refundedShare(c.amountMinor, sumOf(facts.refunds, 'CLAWBACK') + refund.amountMinor, paidFor);
    return { effect: 'CLAWBACK', commissionMinor: Math.max(0, owed - owedBefore), commission: null };
  }

  // No commission (yet), or one an admin rejected: the refund still counts when a
  // later reconciliation gives this payment a commission.
  if (!c || c.status === 'REJECTED') return { effect: 'REDUCED', commissionMinor: 0, commission: null };

  const gross = c.grossAmountMinor ?? c.amountMinor;
  const back = reducedBefore + refund.amountMinor;
  // Cancelled: the row keeps the amount that is cancelled, so the lists still say how much it was.
  if (back >= facts.paymentMinor) {
    return { effect: 'REDUCED', commissionMinor: c.amountMinor, commission: { amountMinor: c.amountMinor, grossAmountMinor: gross, cancelled: true } };
  }
  const amountMinor = gross - refundedShare(gross, back, facts.paymentMinor);
  return { effect: 'REDUCED', commissionMinor: Math.max(0, c.amountMinor - amountMinor), commission: { amountMinor, grossAmountMinor: gross, cancelled: false } };
}

/**
 * A refund on an invoice paid in several parts: each payment gives back its share,
 * so together they give back exactly `amountMinor` and none more than it has left.
 */
export function allocateRefund(parts: readonly { id: string; leftMinor: number }[], amountMinor: number): { id: string; amountMinor: number }[] {
  const whole = parts.reduce((sum, p) => sum + p.leftMinor, 0);
  const out: { id: string; amountMinor: number }[] = [];
  let before = 0;
  let given = 0;
  for (const p of parts) {
    before += p.leftMinor;
    const upTo = refundedShare(amountMinor, before, whole);
    if (upTo > given) out.push({ id: p.id, amountMinor: upTo - given });
    given = upTo;
  }
  return out;
}

/**
 * What a payout of `sumMinor` deducts for a debt: all of it up to the sum, or the
 * amount the admin's screen showed. Null when that amount is not possible.
 */
export function payoutDeduction(sumMinor: number, debtMinor: number, given: number | null): number | null {
  const most = Math.min(sumMinor, debtMinor);
  if (given === null) return most;
  return Number.isSafeInteger(given) && given >= 0 && given <= most ? given : null;
}

/** Spreads a settled amount over the open debts in the order given (oldest first). */
export function allocateSettlement(debts: readonly { id: string; openMinor: number }[], amountMinor: number): { id: string; amountMinor: number }[] {
  const out: { id: string; amountMinor: number }[] = [];
  let left = amountMinor;
  for (const d of debts) {
    const part = Math.min(left, d.openMinor);
    if (part > 0) out.push({ id: d.id, amountMinor: part });
    left -= part;
  }
  return out;
}

/** Days a partner has to transfer a debt back when nobody chose a day. */
export const REPAYMENT_DAYS = 30;

/**
 * What a repayment request still asks for after a settlement. Money the partner
 * transferred counts against it; a payout's deduction or a write-off only lowers it
 * when less is owed at all than was asked for.
 */
export function requestOpenAfter(requestOpenMinor: number, repaidMinor: number, debtMinor: number): number {
  return Math.max(0, Math.min(requestOpenMinor - repaidMinor, debtMinor));
}

/** Of an ended partner's debt, what neither its approved commissions nor a request already covers. */
export function uncoveredDebt(debtMinor: number, approvedMinor: number, requestedMinor: number): number {
  return Math.max(0, debtMinor - approvedMinor - requestedMinor);
}

/**
 * The reference of a refund that came without one. `mark` says when it is the same
 * refund again: the day on the screen, the day and amount of a credit note, or what is
 * refunded on the invoice in all.
 */
export function defaultRefundRef(paymentRef: string, mark: string, maxLength: number): string {
  const suffix = `#R-${mark}`;
  return paymentRef.slice(0, maxLength - suffix.length) + suffix;
}
