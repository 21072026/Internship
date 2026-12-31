// The admin's CSV files of the affiliate programme (docs/affiliate-module.md
// § Admin screens, #4363): commissions, customer payments and partner payouts, with
// the filters and order of the screen they were opened from. Served only by
// /api/admin/export/[dataset], which holds the gates. Rows come from the reads the
// screens use and the file format from the partner's own export, so the two cannot
// disagree. No bank details here: a payout row names the partner, never an IBAN.

import type { Dictionary } from '@/i18n/dictionaries';
import { listCommissions, type CommissionRow, type CommissionStatus } from '@/lib/affiliateCommissions';
import { EXPORT_MAX_ROWS, exportCsv, type ExportCell } from '@/lib/affiliateExportRule';
import { COMMISSION_LIST, PAYMENT_LIST, PAYOUT_LIST, parseListQuery } from '@/lib/affiliateListQueryRule';
import { listPayments } from '@/lib/affiliatePayments';
import { listPayouts } from '@/lib/affiliatePayouts';
import { refundedOf } from '@/lib/affiliateRefundRule';

export const AFFILIATE_ADMIN_EXPORTS = ['affiliate-commissions', 'affiliate-payments', 'affiliate-payouts'] as const;
export type AffiliateAdminExport = (typeof AFFILIATE_ADMIN_EXPORTS)[number];

const SPEC = { 'affiliate-commissions': COMMISSION_LIST, 'affiliate-payments': PAYMENT_LIST, 'affiliate-payouts': PAYOUT_LIST } as const;
const day = (iso: string | null) => iso?.slice(0, 10) ?? null;

/** The file, or the query field the list's own parser refuses. */
export async function affiliateAdminCsv(
  dataset: AffiliateAdminExport,
  orgId: string,
  params: URLSearchParams,
  t: Dictionary,
  locale: string,
): Promise<{ ok: true; csv: string; rows: number; total: number } | { ok: false; field: string }> {
  const parsed = parseListQuery(SPEC[dataset], params);
  if (!parsed.ok) return parsed;
  // The whole filtered list, not the page the screen happened to show.
  const opts = { ...parsed.query, page: 1, perPage: EXPORT_MAX_ROWS };
  const P = t.affiliatePortal;
  const C = t.affiliateCommissions;
  const O = t.affiliatePayouts;
  const code = t.affiliateList.csvPartnerCode;
  let header: string[];
  let rows: ExportCell[][];
  let total: number;
  if (dataset === 'affiliate-commissions') {
    const data = await listCommissions(orgId, { ...opts, status: opts.status as CommissionStatus | null, kind: opts.kind as CommissionRow['kind'] | null });
    header = [P.colPaymentDate, t.affiliateList.csvServiceMonth, C.colPartner, code, P.colCustomer, P.csvCustomerName, t.affiliateList.csvPaymentRef, P.colKind, C.colPayment, C.colCommission, P.csvCurrency, C.colDue, P.colStatus, P.colPaidOn];
    rows = data.rows.map((r) => [
      day(r.accruedAt), r.payment.servicePeriod, r.partner.displayName, r.partner.code, r.customerRef, r.customerLabel, r.payment.externalPaymentRef,
      C[`kind${r.kind}`], { minor: r.payment.amountMinor }, { minor: r.amountMinor }, r.currency, day(r.dueAt), C[`status${r.status}`], day(r.paidAt),
    ]);
    total = data.total;
  } else if (dataset === 'affiliate-payments') {
    const data = await listPayments(orgId, opts);
    header = [P.colPaymentDate, t.affiliateList.csvServiceMonth, C.colPartner, code, P.colCustomer, P.csvCustomerName, t.affiliateList.csvPaymentRef, C.colPayment, C.colCommission, P.csvCurrency, P.colStatus, t.affiliatePayments.csvRefunded];
    rows = data.rows.map((r) => [
      day(r.receivedAt), r.servicePeriod ?? r.receivedAt.slice(0, 7), r.partner.displayName, r.partner.code, r.customerRef, r.customerLabel, r.externalPaymentRef,
      { minor: r.amountMinor }, r.commission ? { minor: r.commission.amountMinor } : null, r.currency,
      r.commission ? C[`status${r.commission.status}`] : null, r.refunds.length > 0 ? { minor: refundedOf(r) } : null,
    ]);
    total = data.total;
  } else {
    const data = await listPayouts(orgId, opts);
    header = [O.colDate, O.colPartner, code, O.colAmount, P.csvCurrency, O.colCount, O.colRef, P.colDeducted];
    rows = data.rows.map((r) => [day(r.paidAt), r.partner.displayName, r.partner.code, { minor: r.amountMinor }, r.currency, r.commissions, r.reference, r.deductedMinor > 0 ? { minor: r.deductedMinor } : null]);
    total = data.total;
  }
  return { ok: true, csv: exportCsv(header, rows, locale), rows: rows.length, total };
}
