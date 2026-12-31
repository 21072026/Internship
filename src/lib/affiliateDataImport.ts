import 'server-only';
// The unified affiliate data import (#4080) — the store half. The rules are pure
// in src/lib/affiliateDataImportRule.ts; docs/affiliate-module.md § Unified data
// import is the contract. Server-only.
//
// One workbook (the template's five tables) runs on the shared engine
// (`runImport`, src/lib/importPreview.ts) over its invoices: a check is the same
// call with a writer that does not write. Order of a real run:
//   1. ONE transaction under the organisation lock: new partners (and their term
//      periods, #4075), partner name/address updates, new customers and their
//      name/end updates, and the HISTORY — the invoices paid up to the cut-off
//      day (or carrying a commission row) as IMPORT payments, their commissions
//      as recorded (IMPORTED) and their payouts. All of it or nothing.
//   2. The partners that got history are re-evaluated (an earlier payment can
//      change a later customer's ordinal).
//   3. The invoices paid after the cut-off day, oldest first, each through the
//      ONE payment writer (recordAffiliatePayment, source INVOICE) — the
//      programme's rules decide their commission, exactly as for a monthly invoice
//      import. An invoice already recorded with a smaller total adds the difference
//      as one more payment (#4238), here or, up to the cut-off day, in the history.
//      Then what was refunded on a recorded invoice, through the one refund writer (#3475).
//      Each is its own transaction and idempotent by its invoice number,
//      so a run stopped half-way is finished by uploading the same file again.
// Any ERROR anywhere in the file blocks steps 1–3: nothing is written.

import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { runImport, type ImportReport, type ParsedTable, type PlannedRow, type RowResult, type RowStatus } from '@/lib/importPreview';
import { monthStartInZone, parseCommissionPlan, termsPlan } from '@/lib/affiliateCommissionRule';
import { listPriceMinor, readStoredPriceList } from '@/lib/affiliatePriceListRule';
import { AffiliateWriteError, lockPartner, nextDifferenceRef, recordAffiliatePayment, resyncPartnerCommissions } from '@/lib/affiliatePaymentWriter';
import { debtSum, settleDebts } from '@/lib/affiliateDebtLedger';
import { createPartnerLocked, lockOrganization } from '@/lib/affiliatePartners';
import { addPartnerTerms, PartnerTermsError } from '@/lib/affiliatePartnerTerms';
import { checkNewPeriod } from '@/lib/affiliatePartnerTermsRule';
import type { RecordedInvoicePart } from '@/lib/affiliateInvoiceTotalRule';
import { refundedOf } from '@/lib/affiliateRefundRule';
import { recordInvoiceRefund } from '@/lib/affiliateRefundWriter';
import { sameKey } from '@/lib/affiliateImportCells';
import {
  checkDataSet,
  invoiceTreatment,
  partnerTotals,
  pricedTransactionCount,
  readDataSheet,
  recordedCountDiffers,
  sheetKindOf,
  type DataIssue,
  type DataSet,
  type DataSheet,
  type ImportCommission,
  type ImportCustomer,
  type ImportInvoice,
  type ImportPartner,
  type ImportPayout,
  type InvoiceTreatment,
  type PartnerTotal,
} from '@/lib/affiliateDataImportRule';
import { logger } from '@/lib/logger';

const TX_OPTIONS = { maxWait: 10_000, timeout: 120_000 } as const;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface SheetReport {
  counts: Record<RowStatus, number>;
  /** Rows that are not UNCHANGED, or are with a reason to read (#4738), at most 500 per sheet. */
  rows: SheetRow[];
}

interface SheetRow {
  row: number;
  key: string;
  status: RowStatus;
  reason?: string;
  /** What a later payment adds to an invoice already recorded, in the plan's currency (#4238). */
  differenceMinor?: number;
  /** What the customer got back on a recorded invoice (#3475). */
  refundMinor?: number;
}

export type DataImportResult =
  | { ok: false; code: 'unreadable' | 'no_plan' | 'invalid_cutoff' }
  | {
      ok: true;
      dryRun: boolean;
      /** True only when a real run wrote. */
      written: boolean;
      /** Why a real run wrote nothing although the file was clean (a lock wait, …); null otherwise. */
      failed: string | null;
      blocked: boolean;
      issues: DataIssue[];
      sheets: Record<DataSheet, SheetReport>;
      /** Which sheet of the workbook each table came from. */
      found: Partial<Record<DataSheet, string>>;
      /** What the file's commissions add up to per partner, to compare with the source. */
      partnerTotals: PartnerTotal[];
      currency: string;
    };

/** Reads an .xlsx (or .xls/.ods) workbook into one table per recognised sheet. */
export async function workbookTables(file: Buffer): Promise<{ tables: Partial<Record<DataSheet, ParsedTable>>; found: Partial<Record<DataSheet, string>>; issues: DataIssue[] } | null> {
  const XLSX = await import('xlsx');
  let wb;
  try {
    wb = XLSX.read(file, { type: 'buffer', cellDates: true });
  } catch {
    return null;
  }
  const tables: Partial<Record<DataSheet, ParsedTable>> = {};
  const found: Partial<Record<DataSheet, string>> = {};
  const issues: DataIssue[] = [];
  for (const name of wb.SheetNames) {
    // Values, not the cell's display format: a date cell → YYYY-MM-DD (its calendar
    // day as the workbook holds it), a number → plain digits with a dot, text as typed.
    const raw = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: '', blankrows: true });
    const grid = raw.map((r) => r.map(cellText));
    const headerAt = grid.findIndex((r) => r.some((c) => c.trim() !== ''));
    if (headerAt < 0) continue;
    const header = grid[headerAt].map((c) => c.trim());
    const kind = sheetKindOf(header);
    if (!kind) continue;
    if (tables[kind]) {
      issues.push({ sheet: kind, row: null, code: 'duplicate_sheet', subject: name });
      continue;
    }
    tables[kind] = {
      header,
      rows: grid.slice(headerAt + 1).map((values, i) => ({ row: i + 1, values })),
      delimiter: ',',
    };
    found[kind] = name;
  }
  return { tables, found, issues };
}

/**
 * One cell as the reader sees it. SheetJS builds a date cell NEAR local midnight
 * (seconds off in some zones), so the day is the local day of the instant rounded
 * to the nearest midnight. A number keeps its digits; a float artefact of a
 * formula (32.9599999…) reads as its two-decimal value, anything finer stays as it
 * is and the amount reader refuses it — nothing is rounded silently.
 */
function cellText(v: unknown): string {
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return '';
    const d = new Date(v.getTime() + 12 * 60 * 60 * 1000);
    d.setHours(0, 0, 0, 0);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  if (typeof v === 'number') {
    if (Number.isInteger(v)) return String(v);
    const cents = Math.round(v * 100);
    return Math.abs(v * 100 - cents) < 1e-6 ? (cents / 100).toFixed(2) : String(v);
  }
  return v === null || v === undefined ? '' : String(v);
}

interface Known {
  partnerId: Map<string, string>;
  partnerFields: Map<string, { displayName: string; contactEmail: string | null; hasTerms: boolean; latestPaymentAt: Date | null; endsAt: Date | null }>;
  customer: Map<string, { id: string; partnerId: string; partnerCode: string; sourceName: string | null; endedAt: Date | null; reverseCharge: boolean; freeUntil: Date | null; country: string | null }>;
  invoices: Set<string>;
  /** The payments recorded for each invoice: the first one and its later differences (#4238). */
  parts: Map<string, RecordedInvoicePart[]>;
  /** The commission stored on each recorded invoice (null = none). */
  commissionOf: Map<string, { amountMinor: number; status: string; paid: boolean; beforeRefund: number | null } | null>;
}

const PART_SELECT = { amountMinor: true, source: true, transactionCount: true, refunds: { select: { amountMinor: true } }, customer: { select: { externalRef: true } } } as const;

async function readKnown(orgId: string, set: DataSet): Promise<Known> {
  const codes = [...new Set([...set.partners.map((p) => p.code), ...set.customers.map((c) => c.partnerCode), ...set.commissions.map((c) => c.partnerCode), ...set.payouts.map((p) => p.partnerCode)])];
  const refs = [...new Set([...set.customers.map((c) => c.ref), ...set.invoices.map((i) => i.customerRef), ...set.commissions.map((c) => c.customerRef)])];
  const invoiceRefs = [...new Set([...set.invoices.map((i) => i.ref), ...set.commissions.map((c) => c.invoiceRef)])];
  const [partners, customers, payments, later] = await Promise.all([
    codes.length ? prisma.affiliatePartner.findMany({ where: { orgId, code: { in: codes } }, select: { id: true, code: true, displayName: true, contactEmail: true, noticeEffectiveAt: true, _count: { select: { termPeriods: true } } } }) : [],
    refs.length ? prisma.affiliateCustomer.findMany({ where: { orgId, externalRef: { in: refs } }, select: { id: true, externalRef: true, sourceName: true, endedAt: true, reverseCharge: true, freeUntil: true, country: true, partnerId: true, partner: { select: { code: true } } } }) : [],
    invoiceRefs.length
      ? prisma.affiliatePayment.findMany({
          where: { orgId, externalPaymentRef: { in: invoiceRefs } },
          select: { externalPaymentRef: true, ...PART_SELECT, commission: { select: { amountMinor: true, grossAmountMinor: true, status: true, payoutId: true } } },
        })
      : [],
    invoiceRefs.length ? prisma.affiliatePayment.findMany({ where: { orgId, invoiceRef: { in: invoiceRefs } }, select: { invoiceRef: true, ...PART_SELECT } }) : [],
  ]);
  const latest = partners.length
    ? await prisma.affiliatePayment.groupBy({ by: ['customerId'], where: { orgId, customer: { partnerId: { in: partners.map((p) => p.id) } } }, _max: { receivedAt: true } })
    : [];
  const customerPartner = partners.length
    ? new Map((await prisma.affiliateCustomer.findMany({ where: { orgId, id: { in: latest.map((l) => l.customerId) } }, select: { id: true, partnerId: true } })).map((c) => [c.id, c.partnerId]))
    : new Map<string, string>();
  const latestBy = new Map<string, Date>();
  for (const l of latest) {
    const pid = customerPartner.get(l.customerId);
    const at = l._max.receivedAt;
    if (pid && at && (!latestBy.has(pid) || at > latestBy.get(pid)!)) latestBy.set(pid, at);
  }
  const parts = new Map<string, RecordedInvoicePart[]>();
  for (const p of [...payments.map((x) => ({ ...x, invoice: x.externalPaymentRef })), ...later.map((x) => ({ ...x, invoice: x.invoiceRef! }))]) {
    const key = sameKey(p.invoice);
    parts.set(key, [...(parts.get(key) ?? []), { customerKey: sameKey(p.customer.externalRef), amountMinor: p.amountMinor, source: p.source, transactionCount: p.transactionCount, refundedMinor: refundedOf(p) }]);
  }
  return {
    parts,
    partnerId: new Map(partners.map((p) => [sameKey(p.code), p.id])),
    partnerFields: new Map(
      partners.map((p) => [sameKey(p.code), { displayName: p.displayName, contactEmail: p.contactEmail, hasTerms: p._count.termPeriods > 0, latestPaymentAt: latestBy.get(p.id) ?? null, endsAt: p.noticeEffectiveAt }]),
    ),
    customer: new Map(customers.map((c) => [sameKey(c.externalRef), { id: c.id, partnerId: c.partnerId, partnerCode: c.partner.code, sourceName: c.sourceName, endedAt: c.endedAt, reverseCharge: c.reverseCharge, freeUntil: c.freeUntil, country: c.country }])),
    invoices: new Set(payments.map((p) => sameKey(p.externalPaymentRef))),
    commissionOf: new Map(
      payments.map((p) => [sameKey(p.externalPaymentRef), p.commission ? { amountMinor: p.commission.amountMinor, status: p.commission.status, paid: p.commission.status === 'PAID' && p.commission.payoutId !== null, beforeRefund: p.commission.grossAmountMinor } : null]),
    ),
  };
}

type Planned = { row: number; key: string; status: Exclude<RowStatus, 'ERROR'>; reason?: string };

function summarise(rows: SheetRow[]): SheetReport {
  const counts: Record<RowStatus, number> = { CREATE: 0, UPDATE: 0, UNCHANGED: 0, SKIP: 0, ERROR: 0 };
  for (const r of rows) counts[r.status] += 1;
  return { counts, rows: rows.filter((r) => r.status !== 'UNCHANGED' || r.reason !== undefined).slice(0, 500) };
}

export async function runDataImport(input: { orgId: string; actorId: string; file: Buffer; cutoff: string | null; dryRun: boolean; now?: Date }): Promise<DataImportResult> {
  const { orgId, actorId, dryRun } = input;
  const now = input.now ?? new Date();
  let cutoff: Date | null = null;
  if (input.cutoff) {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(input.cutoff) ? new Date(`${input.cutoff}T00:00:00Z`) : null;
    if (!day || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== input.cutoff) return { ok: false, code: 'invalid_cutoff' };
    cutoff = new Date(day.getTime() + DAY_MS - 1); // the whole cut-off day
  }

  const book = await workbookTables(input.file);
  if (!book) return { ok: false, code: 'unreadable' };
  const settings = await prisma.affiliateProgramSettings.findUnique({ where: { orgId }, select: { plan: true, priceList: true } });
  const parsedPlan = settings?.plan ? parseCommissionPlan(settings.plan) : null;
  if (!parsedPlan?.ok) return { ok: false, code: 'no_plan' };
  const currency = parsedPlan.plan.currency;
  const priceList = readStoredPriceList(settings?.priceList);

  // Read every sheet; a sheet that is not there is simply empty (a monthly delivery is invoices only).
  const issues: DataIssue[] = [...book.issues];
  const read = <T>(kind: DataSheet): T[] => {
    const table = book.tables[kind];
    if (!table) return [];
    const r = readDataSheet(kind, table, now);
    issues.push(...r.issues);
    return r.rows as T[];
  };
  const set: DataSet = {
    partners: read<ImportPartner>('partners'),
    customers: read<ImportCustomer>('customers'),
    invoices: read<ImportInvoice>('invoices'),
    commissions: read<ImportCommission>('commissions'),
    payouts: read<ImportPayout>('payouts'),
  };
  const known = await readKnown(orgId, set);
  issues.push(
    ...checkDataSet(set, {
      partners: new Set(known.partnerId.keys()),
      customerPartner: new Map([...known.customer].map(([k, c]) => [k, c.partnerCode])),
      invoices: known.invoices,
      commissionOf: known.commissionOf,
      partnerEnd: new Map([...known.partnerFields].filter(([, f]) => f.endsAt !== null).map(([k, f]) => [k, f.endsAt!])),
    }),
  );

  // ── The plan, sheet by sheet ──
  const partnerPlan: Planned[] = [];
  for (const p of set.partners) {
    const existing = known.partnerFields.get(sameKey(p.code));
    // Special terms: exactly the gate addPartnerTerms() applies on the real run
    // (#4075) — the start against the partner's latest payment, and no threshold
    // merged into a 0 % phase — so a clean check never fails on the write.
    if (p.termPeriods.length > 0 && !existing?.hasTerms) {
      for (const period of p.termPeriods) {
        const at = new Date(`${period.effectiveFrom}T00:00:00Z`);
        const merged = termsPlan(parsedPlan.plan, { ...period, effectiveFrom: at });
        const late = checkNewPeriod({ period: { ...period, effectiveFrom: at }, existing: [], latestPaymentAt: existing?.latestPaymentAt ?? null }).length > 0;
        if (late || (merged.switchAtCustomer !== null && merged.percentBps === 0)) {
          issues.push({ sheet: 'partners', row: p.row, code: 'terms_refused', subject: late ? 'special_from' : 'special_percent' });
          break;
        }
      }
    }
    if (!existing) {
      partnerPlan.push({ row: p.row, key: p.code, status: 'CREATE' });
      continue;
    }
    const changed = existing.displayName !== p.name || (p.email !== null && (existing.contactEmail ?? '').toLowerCase() !== p.email);
    partnerPlan.push({ row: p.row, key: p.code, status: changed ? 'UPDATE' : 'UNCHANGED', reason: p.termPeriods.length > 0 && existing.hasTerms ? 'terms_kept' : undefined });
  }
  const customerPlan: Planned[] = set.customers.map((c) => {
    const existing = known.customer.get(sameKey(c.ref));
    if (!existing) return { row: c.row, key: c.ref, status: 'CREATE' };
    const changed = Object.keys(customerChanges(c, existing)).length > 0;
    return { row: c.row, key: c.ref, status: changed ? 'UPDATE' : 'UNCHANGED' };
  });
  const commissionByInvoice = new Map(set.commissions.map((c) => [sameKey(c.invoiceRef), c]));
  const treatment = new Map<string, InvoiceTreatment>();
  const differenceOf = new Map<string, number>();
  for (const i of set.invoices) {
    const key = sameKey(i.ref);
    const taken = invoiceTreatment(i, { recorded: known.parts.get(key) ?? [], hasCommission: commissionByInvoice.has(key), cutoff });
    treatment.set(key, taken.treatment);
    if (taken.differenceMinor !== null) differenceOf.set(key, taken.differenceMinor);
  }
  const commissionPlan: Planned[] = set.commissions.map((c) => ({ row: c.row, key: c.invoiceRef, status: known.invoices.has(sameKey(c.invoiceRef)) ? 'UNCHANGED' : 'CREATE' }));
  const commissionsOfPayout = new Map<string, ImportCommission[]>();
  for (const c of set.commissions) if (c.payoutRef) commissionsOfPayout.set(sameKey(c.payoutRef), [...(commissionsOfPayout.get(sameKey(c.payoutRef)) ?? []), c]);
  const payoutRecorded = (ref: string) => {
    const mine = commissionsOfPayout.get(sameKey(ref)) ?? [];
    return mine.length > 0 && mine.every((c) => known.invoices.has(sameKey(c.invoiceRef)));
  };
  const payoutPlan: Planned[] = set.payouts.map((p) => ({ row: p.row, key: p.ref, status: payoutRecorded(p.ref) ? 'UNCHANGED' : 'CREATE' }));

  // The monthly invoice import's rule (#3846): a month an admin already entered by
  // hand for the customer is not recorded again from an invoice.
  const timeZone = parsedPlan.plan.timeZone;
  const monthKey = (at: Date) => monthStartInZone(at, timeZone).toISOString();
  const throughWriter = (t: InvoiceTreatment | undefined) => t === 'CALCULATED' || t === 'DIFFERENCE';
  const calculated = set.invoices.filter((i) => throughWriter(treatment.get(sameKey(i.ref))));
  const calcCustomerIds = [...new Set(calculated.map((i) => known.customer.get(sameKey(i.customerRef))?.id).filter((x): x is string => !!x))];
  const manualMonths = new Set<string>();
  if (calcCustomerIds.length) {
    const days = calculated.map((i) => i.paidAt.getTime());
    const manual = await prisma.affiliatePayment.findMany({
      where: { orgId, source: 'MANUAL', customerId: { in: calcCustomerIds }, receivedAt: { gte: monthStartInZone(new Date(Math.min(...days)), timeZone), lt: monthStartInZone(new Date(Math.max(...days)), timeZone, 1) } },
      select: { customerId: true, receivedAt: true },
    });
    for (const m of manual) manualMonths.add(`${m.customerId}|${monthKey(m.receivedAt)}`);
  }
  const handEntered = (i: ImportInvoice) => {
    const id = known.customer.get(sameKey(i.customerRef))?.id;
    return id !== undefined && manualMonths.has(`${id}|${monthKey(i.paidAt)}`);
  };

  const blocked = issues.length > 0;
  const issueRows = (sheet: DataSheet) => issues.filter((i) => i.sheet === sheet && i.row !== null).map((i) => ({ row: i.row!, key: i.subject ?? '', status: 'ERROR' as const, reason: i.code }));
  const withIssues = (sheet: DataSheet, planned: Planned[]) => {
    const bad = new Set(issueRows(sheet).map((r) => r.row));
    return [...planned.filter((p) => !bad.has(p.row)), ...issueRows(sheet)].sort((a, b) => a.row - b.row);
  };

  let written = false;
  let deductions: HistoricDeduction[] = [];
  let writeFailed: string | null = null;
  let writeAttempted = false;
  // Steps 1 and 2. Called once; a failure is kept (the transaction rolled back, nothing written).
  const write = async (): Promise<boolean> => {
    writeAttempted = true;
    try {
      const history = await writeHistory({ orgId, actorId, set, known, treatment, differenceOf, commissionByInvoice, currency, payoutRecorded });
      const touched = history.touched;
      deductions = history.deducted;
      written = true;
      // An earlier (history) payment can change a later customer's ordinal: re-judge those partners.
      for (const partnerId of touched) {
        await resyncPartnerCommissions(orgId, partnerId, actorId).catch((e) => logger.error('Data import resync failed', { partnerId, error: e }));
      }
      return true;
    } catch (e) {
      writeFailed = e instanceof Prisma.PrismaClientKnownRequestError ? e.code : e instanceof Error ? e.message.slice(0, 80) : 'failed';
      logger.error('Data import failed', { error: writeFailed });
      return false;
    }
  };

  // The engine over the invoices: validate = the rows read above; resolve = the
  // treatment; apply = the whole write (history in one transaction, then each
  // calculated invoice through the payment writer). A check never reaches `write`.
  const invoiceByRow = new Map(set.invoices.map((i) => [i.row, i]));
  const table = book.tables.invoices ?? { header: [], rows: [], delimiter: ',' as const };
  const report: ImportReport<ImportInvoice> = await runImport<ImportInvoice>({
    dryRun,
    chunkSize: Number.MAX_SAFE_INTEGER,
    parse: () => ({ ...table, rows: table.rows.filter((r) => invoiceByRow.has(r.row)) }),
    validate: (row) => ({ ok: true, row: row.row, key: invoiceByRow.get(row.row)!.ref, value: invoiceByRow.get(row.row)! }),
    resolve: async (rows) => ({
      plan: rows.map(({ row, key, value }): PlannedRow<ImportInvoice> => {
        const t = treatment.get(sameKey(key))!;
        if (throughWriter(t) && handEntered(value)) return { row, key, status: 'SKIP', value, reason: 'month_recorded' };
        const { status, reason } = PLAN_OF[t];
        // A recorded invoice counted differently now (#4738): nothing is repriced, the row says why.
        // A new invoice given back in part or in full since (#4739): recorded, then refunded.
        const counted =
          status === 'UNCHANGED' && recordedCountDiffers(value, known.parts.get(sameKey(key)) ?? [])
            ? 'count_differs'
            : (t === 'HISTORIC' || t === 'CALCULATED') && value.refundedMinor !== null
              ? `${reason}_refund`
              : reason;
        return { row, key, status: blocked && (status === 'CREATE' || status === 'UPDATE') ? 'SKIP' : status, value, reason: counted };
      }),
      absent: [],
    }),
    apply: async (chunk, { dryRun: check }) => {
      if (check || blocked) return chunk.map((r) => ({ row: r.row, key: r.key, status: r.status, reason: r.reason }));
      if (!(await write())) {
        // Nothing was written: every row that would have been is an ERROR with the reason.
        return chunk.map((r) => (r.status === 'CREATE' || r.status === 'UPDATE' ? { row: r.row, key: r.key, status: 'ERROR' as const, reason: writeFailed ?? 'failed' } : { row: r.row, key: r.key, status: r.status, reason: r.reason }));
      }
      const out: RowResult<ImportInvoice>[] = [];
      // History rows are already written; the calculated ones go through the writer, oldest first.
      const calculated = chunk
        .filter((r) => r.reason === 'calculated' || r.reason === 'calculated_refund' || r.reason === 'difference')
        .sort((a, b) => a.value.paidAt.getTime() - b.value.paidAt.getTime());
      const done = new Map<number, RowResult<ImportInvoice>>();
      for (const r of calculated) done.set(r.row, await recordCalculated(orgId, actorId, r, currency, priceList, known));
      for (const r of chunk) if (r.reason === 'refund') done.set(r.row, await recordRefunded(orgId, actorId, r, differenceOf.get(sameKey(r.key)) ?? null, now));
      // A new invoice refunded since (#4739): its payment is written above (history or the writer); now its refund.
      for (const r of chunk) {
        if (r.reason !== 'historic_refund' && r.reason !== 'calculated_refund') continue;
        if (done.get(r.row)?.status === 'ERROR') continue;
        const refunded = await recordRefunded(orgId, actorId, r, r.value.refundedMinor, now);
        done.set(r.row, refunded.status === 'ERROR' ? refunded : { row: r.row, key: r.key, status: 'CREATE', reason: r.reason });
      }
      for (const r of chunk) out.push(done.get(r.row) ?? { row: r.row, key: r.key, status: r.status, reason: r.reason });
      return out;
    },
  });
  // A delivery without invoices still writes its partners, customers and history.
  if (!dryRun && !blocked && !writeAttempted) await write();
  // Debts this run's refunds created, settled by the historic transfers that deducted them (#4740).
  if (written && deductions.length > 0) await settleHistoricDeductions(orgId, actorId, deductions);

  return {
    ok: true,
    dryRun,
    written,
    blocked,
    failed: writeFailed,
    issues,
    found: book.found,
    partnerTotals: partnerTotals(set),
    currency,
    sheets: {
      partners: summarise(withIssues('partners', partnerPlan)),
      customers: summarise(withIssues('customers', customerPlan)),
      invoices: summarise([
        ...report.rows
          .filter((r) => !issueRows('invoices').some((i) => i.row === r.row))
          .map((r) =>
            r.status === 'UPDATE'
              ? { ...r, [r.reason === 'refund' ? 'refundMinor' : 'differenceMinor']: differenceOf.get(sameKey(r.key)) }
              : r.reason === 'historic_refund' || r.reason === 'calculated_refund'
                ? { ...r, refundMinor: invoiceByRow.get(r.row)?.refundedMinor ?? undefined }
                : r,
          ),
        ...issueRows('invoices'),
      ]),
      commissions: summarise(withIssues('commissions', commissionPlan)),
      payouts: summarise(withIssues('payouts', payoutPlan)),
    },
  };
}

/** What an invoice's treatment means for its row in the report. */
const PLAN_OF: Record<InvoiceTreatment, { status: Exclude<RowStatus, 'ERROR'>; reason?: string }> = {
  UNCHANGED: { status: 'UNCHANGED' },
  NOT_PAID: { status: 'SKIP', reason: 'not_paid' },
  HISTORIC: { status: 'CREATE', reason: 'historic' },
  CALCULATED: { status: 'CREATE', reason: 'calculated' },
  DIFFERENCE: { status: 'UPDATE', reason: 'difference' },
  HISTORIC_DIFFERENCE: { status: 'UPDATE', reason: 'historic_difference' },
  REFUND: { status: 'UPDATE', reason: 'refund' },
  DECREASED: { status: 'SKIP', reason: 'total_decreased' },
};

async function recordCalculated(
  orgId: string,
  actorId: string,
  r: PlannedRow<ImportInvoice>,
  currency: string,
  priceList: ReturnType<typeof readStoredPriceList>,
  known: Known,
): Promise<RowResult<ImportInvoice>> {
  const inv = r.value;
  let listAmountMinor: number | null = null;
  // The paid and the free transactions of the month together (#4738, the partial-month rule).
  const count = pricedTransactionCount(inv);
  if (count !== null && priceList) {
    const reverseCharge = inv.reverseCharge ?? known.customer.get(sameKey(inv.customerRef))?.reverseCharge ?? false;
    const price = listPriceMinor(priceList, count, { reverseCharge });
    if (price.ok && price.amountMinor > 0) listAmountMinor = price.amountMinor;
  }
  try {
    const written = await recordAffiliatePayment({
      orgId,
      customerExternalRef: inv.customerRef,
      amountMinor: inv.paidMinor,
      listAmountMinor,
      transactionCount: listAmountMinor !== null ? count : null,
      freeTransactionCount: listAmountMinor !== null ? inv.freeTransactionCount : null,
      currency,
      receivedAt: inv.paidAt,
      servicePeriod: inv.servicePeriod,
      externalPaymentRef: inv.ref,
      invoiceTotal: true,
      source: 'INVOICE',
      enteredById: actorId,
    });
    return written.difference ? { row: r.row, key: r.key, status: 'UPDATE', reason: 'difference' } : { row: r.row, key: r.key, status: 'CREATE', reason: 'calculated' };
  } catch (e) {
    if (e instanceof AffiliateWriteError) {
      // A twin delivery recorded it meanwhile: the same invoice, nothing new.
      if (e.code === 'duplicate_payment') return { row: r.row, key: r.key, status: 'UNCHANGED' };
      return { row: r.row, key: r.key, status: 'ERROR', reason: e.code };
    }
    // One invoice's failure never hides the others' outcome.
    return { row: r.row, key: r.key, status: 'ERROR', reason: e instanceof Prisma.PrismaClientKnownRequestError ? e.code : 'failed' };
  }
}

/**
 * A refund on an invoice (#3475/#4739): `amountMinor` is what is newly given back
 * (the treatment's figure). It is dated `refunded_on` when the file gives one, else
 * this run's day, as before #4739.
 */
async function recordRefunded(orgId: string, actorId: string, r: PlannedRow<ImportInvoice>, amountMinor: number | null, now: Date): Promise<RowResult<ImportInvoice>> {
  try {
    await recordInvoiceRefund({
      orgId,
      invoiceRef: r.value.ref,
      customerExternalRef: r.value.customerRef,
      ...(amountMinor !== null ? { amountMinor } : { remainingMinor: r.value.refunded ? 0 : r.value.paidMinor }),
      refundedAt: r.value.refundedOn ?? now,
      source: 'IMPORT',
      enteredById: actorId,
      now,
    });
    return { row: r.row, key: r.key, status: 'UPDATE', reason: 'refund' };
  } catch (e) {
    if (e instanceof AffiliateWriteError && e.code === 'duplicate_refund') return { row: r.row, key: r.key, status: 'UNCHANGED' };
    return { row: r.row, key: r.key, status: 'ERROR', reason: e instanceof AffiliateWriteError || e instanceof Prisma.PrismaClientKnownRequestError ? e.code : 'failed' };
  }
}

/** A historic transfer reduced by a debt (#4740): settled after the run's refunds. */
interface HistoricDeduction {
  id: string;
  partnerId: string;
  paidAt: Date;
  deductedMinor: number;
  currency: string;
}

/** What a delivery changes on a known customer: name, end, free period, country (#4740). */
function customerChanges(
  c: ImportCustomer,
  existing: { sourceName: string | null; endedAt: Date | null; freeUntil: Date | null; country: string | null },
): Prisma.AffiliateCustomerUpdateManyMutationInput {
  const data: Prisma.AffiliateCustomerUpdateManyMutationInput = {};
  if (c.name !== null && existing.sourceName !== c.name) data.sourceName = c.name;
  if (c.cancelledOn !== null && existing.endedAt?.getTime() !== c.cancelledOn.getTime()) data.endedAt = c.cancelledOn;
  if (c.freeUntil !== null && existing.freeUntil?.getTime() !== c.freeUntil.getTime()) data.freeUntil = c.freeUntil;
  if (c.country !== null && existing.country !== c.country) data.country = c.country;
  return data;
}

/**
 * A historic transfer with `deducted_amount` (#4740) settles the partner's open
 * debts that this delivery's refunds created up to the transfer's day, oldest
 * first — the previous system took them off already, so they must not be taken
 * off again here. What is left of the deduction (a debt from before, never in
 * this system) stays on the transfer as a figure only.
 */
async function settleHistoricDeductions(orgId: string, actorId: string, deductions: readonly HistoricDeduction[]): Promise<void> {
  for (const d of [...deductions].sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime())) {
    try {
      await prisma.$transaction(async (tx) => {
        await lockPartner(tx, orgId, d.partnerId);
        const endOfDay = new Date(Date.UTC(d.paidAt.getUTCFullYear(), d.paidAt.getUTCMonth(), d.paidAt.getUTCDate(), 23, 59, 59, 999));
        const rows = await tx.affiliateClawback.findMany({
          where: { orgId, partnerId: d.partnerId, currency: d.currency, openMinor: { gt: 0 }, refund: { refundedAt: { lte: endOfDay } } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: { id: true, openMinor: true, currency: true },
        });
        const amountMinor = Math.min(d.deductedMinor, debtSum(rows));
        if (amountMinor === 0) return;
        const settled = await settleDebts(tx, { orgId, partnerId: d.partnerId, debts: rows, amountMinor, kind: 'PAYOUT', payoutId: d.id, actorId });
        if (!settled) throw new Error('settle_conflict');
      }, TX_OPTIONS);
    } catch (e) {
      // The import itself stands; the debt stays open for a person to settle.
      logger.error('Data import: settling a historic deduction failed', { payoutId: d.id, error: e instanceof Error ? e.message : 'failed' });
    }
  }
}

/** Step 1: partners, customers and the history, in one transaction. */
async function writeHistory(args: {
  orgId: string;
  actorId: string;
  set: DataSet;
  known: Known;
  treatment: Map<string, InvoiceTreatment>;
  differenceOf: Map<string, number>;
  commissionByInvoice: Map<string, ImportCommission>;
  currency: string;
  payoutRecorded: (ref: string) => boolean;
}): Promise<{ touched: Set<string>; deducted: HistoricDeduction[] }> {
  const { orgId, actorId, set, known, treatment, differenceOf, commissionByInvoice, currency, payoutRecorded } = args;
  const fileCustomerPartner = new Map(set.customers.map((c) => [sameKey(c.ref), sameKey(c.partnerCode)]));
  const touched = new Set<string>();
  const deducted: HistoricDeduction[] = [];
  await prisma.$transaction(async (tx) => {
    await lockOrganization(tx, orgId);
    const partnerId = new Map(known.partnerId);

    for (const p of set.partners) {
      const key = sameKey(p.code);
      const existing = known.partnerFields.get(key);
      if (!existing) {
        const created = await createPartnerLocked(tx, orgId, { code: p.code, displayName: p.name, contactEmail: p.email }, actorId);
        partnerId.set(key, created.id);
        if (p.status === 'TERMINATED') await tx.affiliatePartner.updateMany({ where: { id: created.id, orgId }, data: { status: 'TERMINATED', noticeEffectiveAt: p.endedOn } });
        for (const period of p.termPeriods) await addPartnerTerms(orgId, created.id, { ...period }, actorId, tx);
        continue;
      }
      const id = partnerId.get(key)!;
      const data: Prisma.AffiliatePartnerUpdateManyMutationInput = {};
      if (existing.displayName !== p.name) data.displayName = p.name;
      if (p.email !== null && (existing.contactEmail ?? '').toLowerCase() !== p.email) data.contactEmail = p.email;
      if (Object.keys(data).length) await tx.affiliatePartner.updateMany({ where: { id, orgId }, data });
      if (p.termPeriods.length > 0 && !existing.hasTerms) for (const period of p.termPeriods) await addPartnerTerms(orgId, id, { ...period }, actorId, tx);
    }

    // Customers: registered on their own day, else their first invoice's.
    const firstInvoice = new Map<string, Date>();
    for (const i of set.invoices) {
      const k = sameKey(i.customerRef);
      const at = i.paidAt;
      if (!firstInvoice.has(k) || at < firstInvoice.get(k)!) firstInvoice.set(k, at);
    }
    const customerId = new Map([...known.customer].map(([k, c]) => [k, c.id]));
    for (const c of set.customers) {
      const key = sameKey(c.ref);
      const existing = known.customer.get(key);
      if (!existing) {
        const row = await tx.affiliateCustomer.create({
          data: {
            orgId,
            partnerId: partnerId.get(sameKey(c.partnerCode))!,
            externalRef: c.ref,
            sourceName: c.name,
            endedAt: c.cancelledOn,
            freeUntil: c.freeUntil,
            country: c.country,
            createdAt: c.registeredOn ?? firstInvoice.get(key) ?? new Date(),
          },
          select: { id: true },
        });
        customerId.set(key, row.id);
        continue;
      }
      const data = customerChanges(c, existing);
      if (Object.keys(data).length) await tx.affiliateCustomer.updateMany({ where: { id: existing.id, orgId }, data });
    }

    // History: the invoices paid up to the cut-off day, as they were.
    const history = set.invoices.filter((i) => treatment.get(sameKey(i.ref)) === 'HISTORIC');
    const paymentId = new Map<string, string>();
    for (const i of history) {
      const row = await tx.affiliatePayment.create({
        data: {
          orgId,
          customerId: customerId.get(sameKey(i.customerRef))!,
          amountMinor: i.paidMinor,
          transactionCount: pricedTransactionCount(i),
          freeTransactionCount: i.transactionCount !== null ? i.freeTransactionCount : null,
          currency,
          receivedAt: i.paidAt,
          servicePeriod: i.servicePeriod,
          source: 'IMPORT',
          externalPaymentRef: i.ref,
          enteredById: actorId,
        },
        select: { id: true },
      });
      paymentId.set(sameKey(i.ref), row.id);
    }
    // A recorded invoice paid further before the cut-off day (#4238): the difference is
    // history too, without a commission (the previous system settled it).
    const historicDifferences = set.invoices.filter((i) => treatment.get(sameKey(i.ref)) === 'HISTORIC_DIFFERENCE');
    for (const i of historicDifferences) {
      const key = sameKey(i.ref);
      const customer = known.customer.get(sameKey(i.customerRef))!;
      await tx.affiliatePayment.create({
        data: {
          orgId,
          customerId: customer.id,
          amountMinor: differenceOf.get(key)!,
          currency,
          receivedAt: i.paidAt,
          servicePeriod: i.servicePeriod,
          source: 'IMPORT',
          externalPaymentRef: await nextDifferenceRef(tx, orgId, i.ref, known.parts.get(key)!.length),
          invoiceRef: i.ref,
          enteredById: actorId,
        },
      });
      touched.add(customer.partnerId);
    }
    const payoutId = new Map<string, { id: string; paidAt: Date }>();
    for (const p of set.payouts) {
      if (payoutRecorded(p.ref)) continue; // a repeat delivery
      const pid = partnerId.get(sameKey(p.partnerCode))!;
      const row = await tx.affiliatePayout.create({
        data: { orgId, partnerId: pid, amountMinor: p.amountMinor, deductedMinor: p.deductedMinor, currency, paidAt: p.paidAt, reference: p.bankReference, paidById: actorId },
        select: { id: true, paidAt: true },
      });
      payoutId.set(sameKey(p.ref), row);
      if (p.deductedMinor > 0) deducted.push({ id: row.id, partnerId: pid, paidAt: row.paidAt, deductedMinor: p.deductedMinor, currency });
    }
    for (const i of history) {
      const c = commissionByInvoice.get(sameKey(i.ref));
      const existingCustomer = known.customer.get(sameKey(i.customerRef));
      const pid = existingCustomer?.partnerId ?? partnerId.get(fileCustomerPartner.get(sameKey(i.customerRef))!)!;
      touched.add(pid);
      if (!c) continue;
      const payout = c.payoutRef ? payoutId.get(sameKey(c.payoutRef)) : undefined;
      await tx.affiliateCommission.create({
        data: {
          orgId,
          partnerId: pid,
          customerId: customerId.get(sameKey(i.customerRef))!,
          paymentId: paymentId.get(sameKey(i.ref))!,
          kind: 'IMPORTED',
          amountMinor: c.amountMinor,
          currency,
          accruedAt: i.paidAt,
          dueAt: payout?.paidAt ?? i.paidAt,
          windowEndsAt: null,
          planVersion: 0,
          status: c.status,
          payoutId: payout?.id ?? null,
          paidAt: payout?.paidAt ?? null,
          calculationNote: c.note,
        },
      });
    }
    // Re-check every payout written against its commissions as stored.
    for (const p of set.payouts) {
      const row = payoutId.get(sameKey(p.ref));
      if (!row) continue;
      const sum = await tx.affiliateCommission.aggregate({ where: { orgId, payoutId: row.id }, _sum: { amountMinor: true } });
      if ((sum._sum.amountMinor ?? 0) !== p.amountMinor + p.deductedMinor) throw new Error('payout_sum_after_write');
    }

    await tx.auditLog.create({
      data: {
        orgId,
        actorId,
        action: 'affiliate.data_import.run',
        detail: JSON.stringify({
          partners: set.partners.length,
          customers: set.customers.length,
          invoices: set.invoices.length,
          history: history.length + historicDifferences.length,
          commissions: set.commissions.length,
          payouts: payoutId.size,
        }),
      },
    });
  }, TX_OPTIONS).catch((e) => {
    if (e instanceof PartnerTermsError) throw new Error(`terms_refused: ${e.code}`);
    throw e;
  });
  return { touched, deducted };
}

