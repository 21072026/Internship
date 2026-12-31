// The monthly invoice import (#3846, docs/affiliate-module.md § Monthly invoice
// import): the Prisma-aware half of src/lib/affiliateInvoiceImportRule.ts.
//
// It runs on the shared import engine (`runImport`, src/lib/importPreview.ts): a
// preview is the same run with a writer that does not write. Every payment goes
// through the ONE payment writer (`recordAffiliatePayment`, source INVOICE), so an
// imported invoice earns exactly the commission a typed one would, under the same
// partner lock, and an invoice number already recorded is refused there too.
//
// The plan, per row (the rule decides what a row SAYS, this file what it MEANS here):
//   - invoice number already recorded in this organisation with this total → UNCHANGED
//     (a re-upload adds nothing); with less → UPDATE, the difference is one more
//     payment (#4238); with more → UPDATE, a refund of what is missing (#3475), or SKIP
//     (`total_decreased`) when the payment was typed by hand;
//   - a negative amount → a refund on the invoice it names, dated that day; SKIP when no
//     such invoice is recorded. The same credit note again → UNCHANGED;
//   - the same invoice number twice in the file → the second is SKIP;
//   - a customer number no partner brought → SKIP (the file names no partner);
//   - a month for which the customer already has a payment typed BY HAND (e.g.
//     its first month, entered by transaction count before the file existed)
//     → SKIP, so that month is not counted twice. Several invoices of one month
//     from files are fine: each has its own number;
//   - otherwise CREATE. With a transaction column and a price list, the month's
//     list price is stored beside the paid amount (`listAmountMinor`): the
//     one-off commission is chosen by it, the percent earns on what was paid (#3845).
//
// The column choice is saved on the organisation after a real run, so next month
// the screen starts from it. Audited once per run with counts only.

import 'server-only';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { parseDelimited, runImport, type ImportReport, type PlannedRow, type RowResult } from '@/lib/importPreview';
import { DEFAULT_PLAN_TIME_ZONE, monthStartInZone, parseCommissionPlan } from '@/lib/affiliateCommissionRule';
import { listPriceMinor, readStoredPriceList } from '@/lib/affiliatePriceListRule';
import { AffiliateWriteError, recordAffiliatePayment } from '@/lib/affiliatePaymentWriter';
import { invoiceDifference, type RecordedInvoicePart } from '@/lib/affiliateInvoiceTotalRule';
import { MAX_REF_LENGTH } from '@/lib/affiliateCommissionSync';
import { defaultRefundRef, refundedOf } from '@/lib/affiliateRefundRule';
import { recordInvoiceRefund } from '@/lib/affiliateRefundWriter';
import {
  INVOICE_IMPORT_MAX_ROWS,
  parseInvoiceColumns,
  readStoredInvoiceColumns,
  validateInvoiceRow,
  type ColumnsIssue,
  type InvoiceColumns,
  type InvoiceRow,
} from '@/lib/affiliateInvoiceImportRule';

export interface InvoicePlan extends InvoiceRow {
  customerId: string;
  listAmountMinor: number | null;
  /** On an UPDATE: what is added to the invoice's recorded total (#4238). */
  differenceMinor: number | null;
  /** On an UPDATE: what the customer got back (#3475). */
  refundMinor: number | null;
}

export type InvoiceImportResult =
  | { ok: false; code: 'empty_file' | 'too_many_rows' | 'no_plan'; header: string[] }
  | { ok: false; code: 'columns'; header: string[]; columns: InvoiceColumns | null; issues: ColumnsIssue[] }
  | { ok: true; header: string[]; columns: InvoiceColumns; report: ImportReport<InvoicePlan> };

const dayOf = (d: Date) => d.toISOString().slice(0, 10);

export async function runInvoiceImport(input: {
  orgId: string;
  actorId: string;
  csv: string;
  /** The admin's choice; absent → the saved one. */
  columns?: unknown;
  dryRun: boolean;
  now?: Date;
}): Promise<InvoiceImportResult> {
  const { orgId, actorId, dryRun } = input;
  const now = input.now ?? new Date();
  const table = parseDelimited(input.csv);
  const header = table.header;
  if (header.length === 0 || table.rows.length === 0) return { ok: false, code: 'empty_file', header };
  if (table.rows.length > INVOICE_IMPORT_MAX_ROWS) return { ok: false, code: 'too_many_rows', header };

  const settings = await prisma.affiliateProgramSettings.findUnique({
    where: { orgId },
    select: { plan: true, priceList: true, invoiceColumns: true },
  });
  const plan = settings?.plan ? parseCommissionPlan(settings.plan) : null;
  if (!plan?.ok) return { ok: false, code: 'no_plan', header };
  const currency = plan.plan.currency;
  const timeZone = plan.plan.timeZone ?? DEFAULT_PLAN_TIME_ZONE;
  const priceList = readStoredPriceList(settings?.priceList);

  const saved = readStoredInvoiceColumns(settings?.invoiceColumns);
  const parsed = parseInvoiceColumns(input.columns ?? saved, header);
  if (!parsed.ok) return { ok: false, code: 'columns', header, columns: saved, issues: parsed.issues };
  const columns = parsed.columns;

  const monthKey = (at: Date) => monthStartInZone(at, timeZone).toISOString();

  const report = await runImport<InvoiceRow, InvoicePlan>({
    parse: () => table,
    dryRun,
    validate: (row, h) => {
      const v = validateInvoiceRow(row, h, columns, now);
      if (v.ok && v.value.currency !== null && v.value.currency !== currency) {
        return { ok: false, row: v.row, key: v.key, status: 'ERROR', reason: 'currency_mismatch' };
      }
      return v;
    },
    resolve: async (rows) => {
      const refs = [...new Set(rows.map((r) => r.value.invoiceRef))];
      const customerRefs = [...new Set(rows.map((r) => r.value.customerRef))];
      const [recorded, customers] = await Promise.all([
        prisma.affiliatePayment.findMany({
          where: { orgId, OR: [{ externalPaymentRef: { in: refs } }, { invoiceRef: { in: refs } }] },
          select: { externalPaymentRef: true, invoiceRef: true, customerId: true, amountMinor: true, source: true, transactionCount: true, refunds: { select: { amountMinor: true, refundedAt: true, externalRefundRef: true } } },
        }),
        prisma.affiliateCustomer.findMany({ where: { orgId, externalRef: { in: customerRefs } }, select: { id: true, externalRef: true, reverseCharge: true } }),
      ]);
      const recordedBy = new Map<string, RecordedInvoicePart[]>();
      // Refunds already recorded, by any path: one reference can cover several payments.
      const refundsBy = new Map<string, Map<string, { day: string; amountMinor: number }>>();
      for (const p of recorded) {
        const invoice = (p.invoiceRef ?? p.externalPaymentRef).toLowerCase();
        recordedBy.set(invoice, [...(recordedBy.get(invoice) ?? []), { ...p, customerKey: p.customerId, refundedMinor: refundedOf(p) }]);
        const refunds = refundsBy.get(invoice) ?? new Map<string, { day: string; amountMinor: number }>();
        for (const x of p.refunds) {
          const at = x.externalRefundRef.toLowerCase();
          refunds.set(at, { day: dayOf(x.refundedAt), amountMinor: (refunds.get(at)?.amountMinor ?? 0) + x.amountMinor });
        }
        refundsBy.set(invoice, refunds);
      }
      const customerBy = new Map(customers.map((c) => [c.externalRef.toLowerCase(), c]));

      // Months already typed by hand, per customer (one query over the file's span).
      const days = rows.map((r) => r.value.receivedAt.getTime());
      const manual =
        customers.length === 0
          ? []
          : await prisma.affiliatePayment.findMany({
              where: {
                orgId,
                source: 'MANUAL',
                customerId: { in: customers.map((c) => c.id) },
                receivedAt: { gte: monthStartInZone(new Date(Math.min(...days)), timeZone), lt: monthStartInZone(new Date(Math.max(...days)), timeZone, 1) },
              },
              select: { customerId: true, receivedAt: true },
            });
      const manualMonths = new Set(manual.map((p) => `${p.customerId}|${monthKey(p.receivedAt)}`));

      const seen = new Set<string>();
      // Credit notes of this file, by invoice: not written yet when the next row is judged.
      const credited = new Map<string, { marks: Set<string>; amountMinor: number }>();
      const reduced = new Set<string>();
      const created = new Map<string, { customerId: string; paidMinor: number }>();
      const plan: PlannedRow<InvoicePlan>[] = rows.map(({ row, key, value }) => {
        const skip = (reason: string, status: 'SKIP' | 'UNCHANGED' = 'SKIP'): PlannedRow<InvoicePlan> => ({
          row,
          key,
          status,
          reason,
          value: { ...value, customerId: '', listAmountMinor: null, differenceMinor: null, refundMinor: null },
        });
        const ref = value.invoiceRef.toLowerCase();
        const customer = customerBy.get(value.customerRef.toLowerCase());
        const parts = recordedBy.get(ref) ?? [];
        const noted = credited.get(ref);
        const asRefund = (refundMinor: number): PlannedRow<InvoicePlan> => ({
          row,
          key,
          status: 'UPDATE',
          reason: 'refund',
          value: { ...value, customerId: customer?.id ?? '', listAmountMinor: null, differenceMinor: null, refundMinor },
          targetId: customer?.id,
        });
        if (value.refund) {
          const mark = `${dayOf(value.receivedAt)}|${value.paidMinor}`;
          if ([...(refundsBy.get(ref)?.values() ?? [])].some((x) => `${x.day}|${x.amountMinor}` === mark)) return skip('already_recorded', 'UNCHANGED');
          if (noted?.marks.has(mark) || reduced.has(ref)) return skip('duplicate_in_file');
          if (!customer) return skip('unknown_customer');
          // Recorded before, or a payment earlier in this file.
          const ours = parts.length > 0 ? parts.every((p) => p.customerKey === customer.id) : created.get(ref)?.customerId === customer.id;
          if (!ours) return skip('refund_without_invoice');
          const left = parts.length > 0 ? parts.reduce((sum, p) => sum + p.amountMinor - (p.refundedMinor ?? 0), 0) : created.get(ref)!.paidMinor;
          if (value.paidMinor > left - (noted?.amountMinor ?? 0)) return skip('refund_exceeds_payment');
          credited.set(ref, { marks: new Set([...(noted?.marks ?? []), mark]), amountMinor: (noted?.amountMinor ?? 0) + value.paidMinor });
          return asRefund(value.paidMinor);
        }
        const before = noted && parts.length > 0 ? [{ ...parts[0], refundedMinor: (parts[0].refundedMinor ?? 0) + noted.amountMinor }, ...parts.slice(1)] : parts;
        const difference = invoiceDifference(before, { customerKey: customer?.id ?? '', paidMinor: value.paidMinor });
        if (difference.kind === 'SAME') return skip('already_recorded', 'UNCHANGED');
        if (seen.has(ref)) return skip('duplicate_in_file');
        seen.add(ref);
        if (difference.kind === 'DECREASED') {
          if (difference.refundMinor === null || !customer) return skip('total_decreased');
          reduced.add(ref);
          return asRefund(difference.refundMinor);
        }
        if (!customer) return skip('unknown_customer');
        if (manualMonths.has(`${customer.id}|${monthKey(value.receivedAt)}`)) return skip('month_recorded');
        if (difference.kind === 'DIFFERENCE') {
          return { row, key, status: 'UPDATE', reason: 'difference', value: { ...value, customerId: customer.id, listAmountMinor: null, differenceMinor: difference.amountMinor, refundMinor: null }, targetId: customer.id };
        }
        let listAmountMinor: number | null = null;
        if (value.transactionCount !== null && priceList) {
          const price = listPriceMinor(priceList, value.transactionCount, { reverseCharge: customer.reverseCharge });
          if (price.ok && price.amountMinor > 0) listAmountMinor = price.amountMinor;
        }
        created.set(ref, { customerId: customer.id, paidMinor: value.paidMinor });
        return { row, key, status: 'CREATE', value: { ...value, customerId: customer.id, listAmountMinor, differenceMinor: null, refundMinor: null }, targetId: customer.id };
      });
      return { plan, absent: [] };
    },
    apply: async (chunk, { dryRun: preview }) => {
      const out: RowResult<InvoicePlan>[] = [];
      for (const r of chunk) {
        if (preview || (r.status !== 'CREATE' && r.status !== 'UPDATE')) {
          out.push({ row: r.row, key: r.key, status: r.status, reason: r.reason, value: r.value, targetId: r.targetId });
          continue;
        }
        try {
          if (r.value.refundMinor !== null) {
            const { refund, refundMinor, paidMinor, receivedAt, invoiceRef } = r.value;
            await recordInvoiceRefund({
              orgId,
              invoiceRef,
              customerExternalRef: r.value.customerRef,
              // A credit note names its amount and day; a smaller total what is still paid, seen today.
              ...(refund
                ? { amountMinor: refundMinor, refundedAt: receivedAt, externalRefundRef: defaultRefundRef(invoiceRef, `${dayOf(receivedAt)}-${refundMinor}`, MAX_REF_LENGTH) }
                : { remainingMinor: paidMinor, refundedAt: now }),
              source: 'INVOICE',
              enteredById: actorId,
              now,
            });
            out.push({ row: r.row, key: r.key, status: 'UPDATE', reason: 'refund', value: r.value, targetId: r.targetId });
            continue;
          }
          // One payment, one writer call: its own transaction under the partner lock.
          const written = await recordAffiliatePayment({
            orgId,
            customerExternalRef: r.value.customerRef,
            amountMinor: r.value.paidMinor,
            listAmountMinor: r.value.listAmountMinor,
            transactionCount: r.value.listAmountMinor !== null ? r.value.transactionCount : null,
            currency,
            receivedAt: r.value.receivedAt,
            servicePeriod: r.value.servicePeriod,
            externalPaymentRef: r.value.invoiceRef,
            invoiceTotal: true,
            source: 'INVOICE',
            enteredById: actorId,
            now,
          });
          out.push(
            written.difference
              ? { row: r.row, key: r.key, status: 'UPDATE', reason: 'difference', value: { ...r.value, differenceMinor: written.amountMinor }, targetId: r.targetId }
              : { row: r.row, key: r.key, status: 'CREATE', value: r.value, targetId: r.targetId },
          );
        } catch (e) {
          if (!(e instanceof AffiliateWriteError)) throw e;
          // Recorded between the plan and the write (a second run, a typed entry): nothing new.
          if (e.code === 'duplicate_payment' || e.code === 'duplicate_refund') out.push({ row: r.row, key: r.key, status: 'UNCHANGED', reason: 'already_recorded', value: r.value });
          else out.push({ row: r.row, key: r.key, status: 'ERROR', reason: e.issues.length > 0 ? `${e.code}:${e.issues.join(',')}` : e.code, value: r.value });
        }
      }
      return out;
    },
  });

  if (!dryRun) {
    const value = columns as unknown as Prisma.InputJsonValue;
    await prisma.affiliateProgramSettings.update({ where: { orgId }, data: { invoiceColumns: value } });
    await prisma.auditLog.create({
      data: { orgId, actorId, action: 'affiliate.invoice_import', detail: JSON.stringify({ total: report.total, counts: report.counts }) },
    });
  }
  return { ok: true, header, columns, report };
}
