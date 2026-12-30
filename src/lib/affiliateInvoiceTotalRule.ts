// One invoice, several payments (#4238, docs/affiliate-module.md § One invoice,
// several payments) — PURE and dependency-free
// (scripts/test/affiliate-invoice-total-rule.test.mjs).
//
// The billing side tells an invoice's number and the TOTAL paid on it so far.
// When that total has grown since the invoice was recorded, the difference is one
// more payment; when it has not, nothing is new. A smaller total means money was given
// back: the imports record a refund (#3475), never a negative payment.
//
// The three entry paths (unified data import, monthly invoice CSV, account event)
// ask this one rule for their preview, and the payment writer asks it again under
// the partner lock.

/** One payment already recorded for the invoice: its first one, or a later difference. */
export interface RecordedInvoicePart {
  /** The customer it was recorded for; compared as given (the caller normalises). */
  customerKey: string;
  amountMinor: number;
  source: 'MANUAL' | 'API' | 'IMPORT' | 'INVOICE';
  transactionCount: number | null;
  /** What the customer got back on it (#3475); 0 or absent when nothing. */
  refundedMinor?: number;
}

export type InvoiceDifference =
  /** The invoice is not recorded yet. */
  | { kind: 'NEW' }
  /** Nothing to add: the same total, another customer's invoice, or one typed by transaction count. */
  | { kind: 'SAME' }
  | { kind: 'DIFFERENCE'; amountMinor: number; recordedMinor: number }
  /**
   * Less than what is left of it. `refundMinor`: what was given back since, or null when a
   * payment was typed by hand, where a smaller total may just as well correct a typo.
   */
  | { kind: 'DECREASED'; recordedMinor: number; refundMinor: number | null };

export function invoiceDifference(parts: readonly RecordedInvoicePart[], total: { customerKey: string; paidMinor: number }): InvoiceDifference {
  if (parts.length === 0) return { kind: 'NEW' };
  if (parts.some((p) => p.customerKey !== total.customerKey)) return { kind: 'SAME' };
  // Typed by hand as a transaction count: the stored amount is the list price, not
  // what was paid, so there is no paid total to compare with.
  if (parts.some((p) => p.source === 'MANUAL' && p.transactionCount !== null)) return { kind: 'SAME' };
  const recordedMinor = parts.reduce((sum, p) => sum + p.amountMinor, 0);
  // After a refund the billing side may keep sending what was paid, or start sending
  // what is left of it: neither says anything new.
  const netMinor = recordedMinor - parts.reduce((sum, p) => sum + (p.refundedMinor ?? 0), 0);
  if (total.paidMinor >= netMinor && total.paidMinor <= recordedMinor) return { kind: 'SAME' };
  if (total.paidMinor < netMinor) {
    return { kind: 'DECREASED', recordedMinor, refundMinor: parts.some((p) => p.source === 'MANUAL') ? null : netMinor - total.paidMinor };
  }
  return { kind: 'DIFFERENCE', amountMinor: total.paidMinor - recordedMinor, recordedMinor };
}

/**
 * The payment reference of an invoice's nth payment (n ≥ 2): `INV-1#2`. References
 * are unique per organisation, so the caller takes the next n while one is taken.
 */
export function differenceRef(invoiceRef: string, n: number, maxLength: number): string {
  const suffix = `#${n}`;
  return invoiceRef.slice(0, maxLength - suffix.length) + suffix;
}
