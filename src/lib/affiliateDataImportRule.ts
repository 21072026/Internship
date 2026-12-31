// The unified affiliate data import (#4080, docs/affiliate-module.md § Unified
// data import) — PURE and dependency-free apart from its siblings
// (scripts/test/affiliate-data-import-rule.test.mjs).
//
// One workbook, five tables, the same format for the first takeover and every
// later delivery: partners, customers, invoices, the commissions already
// calculated (and their payouts) up to a cut-off day. A sheet is recognised by
// its COLUMNS, not its name, so a renamed tab still reads. Extra columns are
// ignored. This module reads every row and checks the set against itself; what
// already exists in the database is the store's half (src/lib/affiliateDataImport.ts).
//
// The keys that make a delivery repeatable: a partner's `partner_code`, a
// customer's `customer_no`, an invoice's `invoice_no` (= the payment reference).
// A payout has no key of its own in our data; it is known by its commissions.
//
// Days are YYYY-MM-DD or DD.MM.YYYY; amounts in the unambiguous
// shapes (parseImportAmount). Nothing is guessed: a cell that does not read is
// an ERROR on its row, and one ERROR stops the whole delivery.

import { parseServicePeriod, servicePeriodInFuture } from './affiliateServicePeriod';
import { headerIndex, type ParsedTable } from './importPreview';
import { invoiceDifference, type RecordedInvoicePart } from './affiliateInvoiceTotalRule';
import { parseCalendarDay } from './calendarDay';
import { PARTNER_CODE_RE } from './affiliateCodeRule';
import { parseImportAmount, readTermColumns, sameKey, type ImportTermPeriod } from './affiliateImportCells';

export const DATA_IMPORT_MAX_ROWS = 50_000;
const MAX_MINOR = 2_147_483_647;
const MAX_REF = 120;
const MAX_NAME = 160;
const MAX_EMAIL = 191;
const MAX_NOTE = 300;

export type DataSheet = 'partners' | 'customers' | 'invoices' | 'commissions' | 'payouts';
export const DATA_SHEETS: readonly DataSheet[] = ['partners', 'customers', 'invoices', 'commissions', 'payouts'];

export const DATA_COLUMNS: Record<DataSheet, { required: readonly string[]; optional: readonly string[] }> = {
  partners: {
    required: ['partner_code', 'name'],
    optional: ['email', 'status', 'registered_on', 'ended_on', 'special_from', 'special_percent', 'special_switch_at_customer', 'special_window_months', 'special_until', 'after_counter'],
  },
  customers: { required: ['customer_no', 'partner_code'], optional: ['customer_name', 'registered_on', 'status', 'cancelled_on', 'free_until', 'country'] },
  invoices: {
    required: ['invoice_no', 'customer_no', 'invoice_date', 'paid_amount'],
    optional: ['billing_month', 'transaction_count', 'free_transaction_count', 'net_amount', 'vat_amount', 'gross_amount', 'reverse_charge', 'paid_on', 'payment_status', 'refunded_amount', 'refunded_on'],
  },
  commissions: { required: ['partner_code', 'customer_no', 'invoice_no', 'commission_amount', 'status'], optional: ['payout_ref', 'calculation_note'] },
  payouts: { required: ['payout_ref', 'partner_code', 'amount', 'paid_on'], optional: ['bank_reference', 'deducted_amount'] },
};

/**
 * Which table a sheet holds, by its header: the sheet whose header carries every
 * required column of exactly one table. Null = not one of ours (an instructions
 * tab, an empty sheet). Checked most specific first, so a sheet with both a
 * customers' and an invoices' header reads as invoices.
 */
export function sheetKindOf(header: readonly string[]): DataSheet | null {
  const has = (c: string) => headerIndex([...header], c) >= 0;
  for (const kind of ['invoices', 'commissions', 'payouts', 'customers', 'partners'] as const) {
    if (DATA_COLUMNS[kind].required.every(has)) return kind;
  }
  return null;
}

export type DataIssueCode =
  | 'missing_sheet'
  | 'duplicate_sheet'
  | 'too_many_rows'
  | 'required'
  | 'too_long'
  | 'invalid_code'
  | 'invalid_email'
  | 'invalid_amount'
  | 'invalid_count'
  | 'free_without_count'
  | 'invalid_country'
  | 'refund_day_without_amount'
  | 'refund_exceeds_paid'
  | 'refund_before_payment'
  | 'invalid_date'
  | 'future_date'
  | 'invalid_status'
  | 'invalid_terms'
  | 'terms_without_from'
  | 'until_before_from'
  | 'ended_without_date'
  | 'duplicate'
  | 'unknown_partner'
  | 'unknown_customer'
  | 'unknown_invoice'
  | 'unknown_payout'
  | 'customer_other_partner'
  | 'commission_other_customer'
  | 'commission_unpaid_invoice'
  | 'paid_without_payout'
  | 'payout_on_unpaid'
  | 'payout_other_partner'
  | 'payout_sum'
  | 'payout_empty'
  | 'payout_partly_recorded'
  | 'terms_refused'
  | 'commission_differs'
  | 'customer_after_end';

export interface DataIssue {
  sheet: DataSheet;
  /** 1-based data row of that sheet; null for a whole-sheet issue. */
  row: number | null;
  code: DataIssueCode;
  /** The column, or the key the issue is about. */
  subject?: string;
}

export interface ImportPartner {
  row: number;
  code: string;
  name: string;
  email: string | null;
  /** ENDED in the file = TERMINATED here, effective `endedOn`. */
  status: 'ACTIVE' | 'TERMINATED';
  endedOn: Date | null;
  termPeriods: ImportTermPeriod[];
}
export interface ImportCustomer {
  row: number;
  ref: string;
  name: string | null;
  partnerCode: string;
  registeredOn: Date | null;
  cancelledOn: Date | null;
  /** The last day of the customer's free period (#4740); may lie ahead. */
  freeUntil: Date | null;
  /** ISO 3166-1 alpha-2, upper case (#4740). Informational. */
  country: string | null;
}
export interface ImportInvoice {
  row: number;
  ref: string;
  customerRef: string;
  invoiceDate: Date;
  /** The day the money counts for: `paid_on`, else the invoice date. */
  paidAt: Date;
  /**
   * The month billed (#4864), its 1st at UTC midnight: where the commission engine
   * places the payment (window, percent switch). Null: not given — the payment is
   * placed by `paidAt`, as before.
   */
  servicePeriod: Date | null;
  /** The month's PAID transactions, as invoiced. */
  transactionCount: number | null;
  /**
   * The same month's FREE transactions (#4738): a free period that ends mid-month.
   * The one-off band is chosen by the list price of both together (#3551/#3842).
   */
  freeTransactionCount: number | null;
  grossMinor: number | null;
  paidMinor: number;
  /** REFUNDED: all of it was given back; a recorded payment is refunded (#3475). */
  refunded: boolean;
  /**
   * What was given back on this invoice so far, gross (#4739): a total, like
   * `paid_amount`, so a repeated delivery adds only what is new. Null: not given.
   */
  refundedMinor: number | null;
  /** The day of the (latest) refund (#4739). Null: the import's day, as before. */
  refundedOn: Date | null;
  /** PAID / PARTIAL earn (paid_amount > 0); OPEN / REFUNDED never do. Absent = PAID when an amount was paid. */
  paid: boolean;
  reverseCharge: boolean | null;
}
/**
 * The count the price list prices for an invoice (#4738): the paid and the free
 * transactions of the month together. Null when the file gives no count.
 */
export function pricedTransactionCount(inv: Pick<ImportInvoice, 'transactionCount' | 'freeTransactionCount'>): number | null {
  if (inv.transactionCount === null) return null;
  return inv.transactionCount + (inv.freeTransactionCount ?? 0);
}

export interface ImportCommission {
  row: number;
  partnerCode: string;
  customerRef: string;
  invoiceRef: string;
  amountMinor: number;
  status: 'PAID' | 'APPROVED';
  payoutRef: string | null;
  /** Why a hand-calculated commission is what it is (#4740); admins only. */
  note: string | null;
}
export interface ImportPayout {
  row: number;
  ref: string;
  partnerCode: string;
  amountMinor: number;
  paidAt: Date;
  bankReference: string | null;
  /** A debt the transfer was reduced by (#4740): amount + deducted = its commissions. */
  deductedMinor: number;
}

export interface DataSet {
  partners: ImportPartner[];
  customers: ImportCustomer[];
  invoices: ImportInvoice[];
  commissions: ImportCommission[];
  payouts: ImportPayout[];
}

// ── Cells ──────────────────────────────────────────────────────────────────

/** YYYY-MM-DD or DD.MM.YYYY (an Excel export in German) → UTC midnight, or null. */
export function parseDay(raw: string): Date | null {
  const t = raw.trim();
  const de = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t);
  if (de) return parseCalendarDay(`${de[3]}-${de[2].padStart(2, '0')}-${de[1].padStart(2, '0')}`);
  return parseCalendarDay(t);
}

type Cell<T> = { ok: true; value: T } | { ok: false; code: DataIssueCode };

function textCell(raw: string, max: number, required: boolean): Cell<string | null> {
  const t = raw.replace(/\s+/g, ' ').trim();
  if (!t) return required ? { ok: false, code: 'required' } : { ok: true, value: null };
  if (t.length > max) return { ok: false, code: 'too_long' };
  return { ok: true, value: t };
}
/**
 * A key (customer, invoice, payout number): trimmed only, never collapsed — the
 * payment writer keeps inner spaces, and "INV  1" and "INV 1" are two references there.
 */
function keyCell(raw: string, required: boolean): Cell<string | null> {
  const t = raw.trim();
  if (!t) return required ? { ok: false, code: 'required' } : { ok: true, value: null };
  if (t.length > MAX_REF) return { ok: false, code: 'too_long' };
  return { ok: true, value: t };
}
function codeCell(raw: string): Cell<string> {
  const t = raw.trim();
  if (!t) return { ok: false, code: 'required' };
  if (t.length > 100 || !PARTNER_CODE_RE.test(t)) return { ok: false, code: 'invalid_code' };
  return { ok: true, value: t };
}
function amountCell(raw: string, required: boolean): Cell<number | null> {
  const t = raw.trim();
  if (!t) return required ? { ok: false, code: 'required' } : { ok: true, value: null };
  const minor = parseImportAmount(t);
  if (minor === null || minor > MAX_MINOR) return { ok: false, code: 'invalid_amount' };
  return { ok: true, value: minor };
}
function dayCell(raw: string, required: boolean, now: Date): Cell<Date | null> {
  const t = raw.trim();
  if (!t) return required ? { ok: false, code: 'required' } : { ok: true, value: null };
  const d = parseDay(t);
  if (!d) return { ok: false, code: 'invalid_date' };
  if (d.getTime() > now.getTime()) return { ok: false, code: 'future_date' };
  return { ok: true, value: d };
}

function getter(table: ParsedTable, values: string[]) {
  return (name: string) => {
    const i = headerIndex(table.header, name);
    return i < 0 ? '' : (values[i] ?? '').trim();
  };
}

/** A row the operator left empty (a template's spare lines) is not data. */
const isBlank = (values: string[]) => values.every((v) => (v ?? '').trim() === '');

// ── Sheets ─────────────────────────────────────────────────────────────────

export function readDataSheet(kind: DataSheet, table: ParsedTable, now: Date): { rows: unknown[]; issues: DataIssue[] } {
  if (table.rows.length > DATA_IMPORT_MAX_ROWS) return { rows: [], issues: [{ sheet: kind, row: null, code: 'too_many_rows' }] };
  const rows: unknown[] = [];
  const issues: DataIssue[] = [];
  for (const r of table.rows) {
    if (isBlank(r.values)) continue;
    const get = getter(table, r.values);
    const found: DataIssue[] = [];
    const bad = (subject: string, code: DataIssueCode) => found.push({ sheet: kind, row: r.row, code, subject });
    const take = <T>(subject: string, c: Cell<T>): T | undefined => {
      if (c.ok) return c.value;
      bad(subject, c.code);
      return undefined;
    };
    let value: unknown = null;
    if (kind === 'partners') {
      const code = take('partner_code', codeCell(get('partner_code')));
      const name = take('name', textCell(get('name'), MAX_NAME, true));
      const rawEmail = get('email').toLowerCase();
      if (rawEmail && (rawEmail.length > MAX_EMAIL || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail))) bad('email', 'invalid_email');
      const rawStatus = (get('status') || 'ACTIVE').toUpperCase();
      const status = rawStatus === 'ACTIVE' ? 'ACTIVE' : rawStatus === 'ENDED' || rawStatus === 'TERMINATED' ? 'TERMINATED' : null;
      if (!status) bad('status', 'invalid_status');
      const endedOn = take('ended_on', dayCell(get('ended_on'), false, new Date(8.64e15)));
      if (status === 'TERMINATED' && !endedOn) bad('ended_on', 'ended_without_date');
      take('registered_on', dayCell(get('registered_on'), false, now));
      // A cell formatted as "25 %" holds 0.25: refused rather than read as a quarter percent.
      if (/^0[.,]\d+$/.test(get('special_percent'))) bad('special_percent', 'invalid_terms');
      const terms = readTermColumns(get);
      for (const i of terms.issues) bad(i.subject, i.code);
      value = { row: r.row, code, name, email: rawEmail || null, status, endedOn: status === 'TERMINATED' ? endedOn : null, termPeriods: terms.periods };
    } else if (kind === 'customers') {
      const ref = take('customer_no', keyCell(get('customer_no'), true));
      const name = take('customer_name', textCell(get('customer_name'), MAX_NAME, false));
      const partnerCode = take('partner_code', codeCell(get('partner_code')));
      const registeredOn = take('registered_on', dayCell(get('registered_on'), false, now));
      const rawStatus = (get('status') || 'ACTIVE').toUpperCase();
      if (rawStatus !== 'ACTIVE' && rawStatus !== 'CANCELLED') bad('status', 'invalid_status');
      const cancelledOn = take('cancelled_on', dayCell(get('cancelled_on'), false, now));
      if (rawStatus === 'CANCELLED' && !cancelledOn) bad('cancelled_on', 'required');
      // The free period's end may lie ahead (#4740): a day, not limited to the past.
      const rawFreeUntil = get('free_until');
      const freeUntil = rawFreeUntil ? parseDay(rawFreeUntil) : null;
      if (rawFreeUntil && !freeUntil) bad('free_until', 'invalid_date');
      const rawCountry = get('country').toUpperCase();
      if (rawCountry && !/^[A-Z]{2}$/.test(rawCountry)) bad('country', 'invalid_country');
      value = { row: r.row, ref, name, partnerCode, registeredOn, cancelledOn: rawStatus === 'CANCELLED' ? cancelledOn : null, freeUntil, country: rawCountry || null };
    } else if (kind === 'invoices') {
      const ref = take('invoice_no', keyCell(get('invoice_no'), true));
      const customerRef = take('customer_no', keyCell(get('customer_no'), true));
      const invoiceDate = take('invoice_date', dayCell(get('invoice_date'), true, now));
      const paidOn = take('paid_on', dayCell(get('paid_on'), false, now));
      const paidMinor = take('paid_amount', amountCell(get('paid_amount'), true));
      const grossMinor = take('gross_amount', amountCell(get('gross_amount'), false));
      const rawCount = get('transaction_count');
      let transactionCount: number | null = null;
      if (rawCount) {
        if (/^\d{1,9}$/.test(rawCount)) transactionCount = Number(rawCount);
        else bad('transaction_count', 'invalid_count');
      }
      const rawFree = get('free_transaction_count');
      let freeTransactionCount: number | null = null;
      if (rawFree) {
        if (!/^\d{1,9}$/.test(rawFree)) bad('free_transaction_count', 'invalid_count');
        // Free transactions price nothing on their own: they are added to the paid ones.
        else if (transactionCount === null && !rawCount) bad('free_transaction_count', 'free_without_count');
        else freeTransactionCount = Number(rawFree);
      }
      const rawStatus = get('payment_status').toUpperCase();
      if (rawStatus && !['PAID', 'PARTIAL', 'OPEN', 'REFUNDED'].includes(rawStatus)) bad('payment_status', 'invalid_status');
      const rc = get('reverse_charge').toUpperCase();
      const reverseCharge = rc === '' ? null : ['JA', 'YES', 'EVET', 'TRUE', '1'].includes(rc) ? true : ['NEIN', 'NO', 'HAYIR', 'FALSE', '0'].includes(rc) ? false : undefined;
      if (reverseCharge === undefined) bad('reverse_charge', 'invalid_status');
      // A refund (#4739): what was given back so far, and when.
      const refundedMinor = take('refunded_amount', amountCell(get('refunded_amount'), false)) ?? null;
      // REFUNDED with what was paid and what was given back (#4739) was paid first: it is
      // recorded, then refunded. REFUNDED alone keeps its old meaning (never paid here).
      const paidThenRefunded = rawStatus === 'REFUNDED' && (paidMinor ?? 0) > 0 && (refundedMinor ?? 0) > 0;
      const paid = ((rawStatus === '' || rawStatus === 'PAID' || rawStatus === 'PARTIAL') && (paidMinor ?? 0) > 0) || paidThenRefunded;
      const refundedOn = take('refunded_on', dayCell(get('refunded_on'), false, now)) ?? null;
      if (refundedMinor !== null && refundedMinor > 0 && refundedOn === null && !get('refunded_on')) bad('refunded_on', 'required');
      if (refundedOn !== null && (refundedMinor === null || refundedMinor === 0) && rawStatus !== 'REFUNDED') bad('refunded_on', 'refund_day_without_amount');
      if (refundedMinor !== null && paid && typeof paidMinor === 'number' && refundedMinor > paidMinor) bad('refunded_amount', 'refund_exceeds_paid');
      const paidAt = paidOn ?? invoiceDate;
      // The month billed (#4864): a month, never one that has not begun.
      const rawMonth = get('billing_month');
      const servicePeriod = rawMonth ? parseServicePeriod(rawMonth) : null;
      if (rawMonth && !servicePeriod) bad('billing_month', 'invalid_date');
      else if (servicePeriod && servicePeriodInFuture(servicePeriod, now)) bad('billing_month', 'future_date');
      if (refundedOn !== null && paidAt !== undefined && paidAt !== null && refundedOn.getTime() < paidAt.getTime()) bad('refunded_on', 'refund_before_payment');
      value = {
        row: r.row, ref, customerRef, invoiceDate, paidAt, servicePeriod, transactionCount, freeTransactionCount, grossMinor, paidMinor, paid,
        refunded: rawStatus === 'REFUNDED' && !paidThenRefunded, refundedMinor: refundedMinor === 0 ? null : refundedMinor, refundedOn, reverseCharge,
      };
    } else if (kind === 'commissions') {
      const partnerCode = take('partner_code', codeCell(get('partner_code')));
      const customerRef = take('customer_no', keyCell(get('customer_no'), true));
      const invoiceRef = take('invoice_no', keyCell(get('invoice_no'), true));
      const amountMinor = take('commission_amount', amountCell(get('commission_amount'), true));
      const rawStatus = get('status').toUpperCase();
      const status = rawStatus === 'PAID' || rawStatus === 'APPROVED' ? rawStatus : null;
      if (!status) bad('status', 'invalid_status');
      const payoutRef = take('payout_ref', keyCell(get('payout_ref'), false));
      const note = take('calculation_note', textCell(get('calculation_note'), MAX_NOTE, false)) ?? null;
      value = { row: r.row, partnerCode, customerRef, invoiceRef, amountMinor, status, payoutRef, note };
    } else {
      const ref = take('payout_ref', keyCell(get('payout_ref'), true));
      const partnerCode = take('partner_code', codeCell(get('partner_code')));
      const amountMinor = take('amount', amountCell(get('amount'), true));
      const paidAt = take('paid_on', dayCell(get('paid_on'), true, now));
      const bankReference = take('bank_reference', textCell(get('bank_reference'), MAX_REF, false));
      const deductedMinor = take('deducted_amount', amountCell(get('deducted_amount'), false)) ?? 0;
      value = { row: r.row, ref, partnerCode, amountMinor, paidAt, bankReference, deductedMinor };
    }
    if (found.length > 0) issues.push(...found);
    else rows.push(value);
  }
  return { rows, issues };
}

// ── The set against itself (and against what the store already holds) ───────

/** What the database already holds, by key (sameKey). The store fills it; a test passes literals. */
export interface KnownData {
  /** Partner codes that exist. */
  partners: ReadonlySet<string>;
  /** Existing customer → its partner's code. */
  customerPartner: ReadonlyMap<string, string>;
  /** Invoice numbers already recorded as payments. */
  invoices: ReadonlySet<string>;
  /**
   * The commission stored on a recorded invoice, by invoice number. A repeated
   * commission row must say the same (status, amount, paid with a payout); a row that
   * says otherwise is a conflict, never silently dropped (it was paid twice once).
   * `beforeRefund` is set when a refund reduced or cancelled it here (#3475): a file
   * that still says what it was then is a repeat, too.
   */
  commissionOf?: ReadonlyMap<string, { amountMinor: number; status: string; paid: boolean; beforeRefund?: number | null } | null>;
  /** When an existing partner's termination takes effect (sameKey code → day); absent = active. */
  partnerEnd?: ReadonlyMap<string, Date>;
}

/**
 * Cross-checks the set. Every issue at once, by sheet and row. `cutoff` decides
 * nothing here (the store classifies invoices); the commissions sheet is the
 * history by definition.
 */
export function checkDataSet(set: DataSet, known: KnownData): DataIssue[] {
  const issues: DataIssue[] = [];
  const dup = <T>(sheet: DataSheet, rows: T[], key: (r: T) => string, row: (r: T) => number, subject: string) => {
    const seen = new Set<string>();
    for (const r of rows) {
      const k = sameKey(key(r));
      if (seen.has(k)) issues.push({ sheet, row: row(r), code: 'duplicate', subject });
      seen.add(k);
    }
  };
  dup('partners', set.partners, (p) => p.code, (p) => p.row, 'partner_code');
  dup('customers', set.customers, (c) => c.ref, (c) => c.row, 'customer_no');
  dup('invoices', set.invoices, (i) => i.ref, (i) => i.row, 'invoice_no');
  dup('commissions', set.commissions, (c) => c.invoiceRef, (c) => c.row, 'invoice_no');
  dup('payouts', set.payouts, (p) => p.ref, (p) => p.row, 'payout_ref');

  const filePartners = new Set(set.partners.map((p) => sameKey(p.code)));
  const partnerKnown = (code: string) => known.partners.has(sameKey(code)) || filePartners.has(sameKey(code));
  const firstPaidOf = new Map<string, Date>();
  for (const i of set.invoices) {
    const k = sameKey(i.customerRef);
    if (i.paid && (!firstPaidOf.has(k) || i.paidAt < firstPaidOf.get(k)!)) firstPaidOf.set(k, i.paidAt);
  }
  const customerOf = new Map<string, string>(); // customer → partner code (sameKey)
  for (const [c, p] of known.customerPartner) customerOf.set(c, sameKey(p));
  for (const c of set.customers) {
    if (!partnerKnown(c.partnerCode)) issues.push({ sheet: 'customers', row: c.row, code: 'unknown_partner', subject: c.partnerCode });
    const existing = known.customerPartner.get(sameKey(c.ref));
    // One partner per customer, first link wins: a file cannot move a customer.
    if (existing !== undefined && sameKey(existing) !== sameKey(c.partnerCode)) issues.push({ sheet: 'customers', row: c.row, code: 'customer_other_partner', subject: c.ref });
    if (existing === undefined) customerOf.set(sameKey(c.ref), sameKey(c.partnerCode));
    // A new customer of an ended partnership would be tied to it for good (the payment
    // writer refuses it as `partner_terminated`): refused here as well.
    if (existing === undefined) {
      const end = known.partnerEnd?.get(sameKey(c.partnerCode)) ?? set.partners.find((p) => sameKey(p.code) === sameKey(c.partnerCode))?.endedOn ?? null;
      const since = c.registeredOn ?? firstPaidOf.get(sameKey(c.ref)) ?? null;
      if (end && since && since.getTime() >= end.getTime()) issues.push({ sheet: 'customers', row: c.row, code: 'customer_after_end', subject: c.ref });
    }
  }

  const invoiceBy = new Map(set.invoices.map((i) => [sameKey(i.ref), i]));
  for (const i of set.invoices) {
    if (!customerOf.has(sameKey(i.customerRef))) issues.push({ sheet: 'invoices', row: i.row, code: 'unknown_customer', subject: i.customerRef });
  }

  const payoutBy = new Map(set.payouts.map((p) => [sameKey(p.ref), p]));
  const payoutSum = new Map<string, number>();
  for (const c of set.commissions) {
    const inv = invoiceBy.get(sameKey(c.invoiceRef));
    const recorded = known.invoices.has(sameKey(c.invoiceRef));
    if (!inv && !recorded) issues.push({ sheet: 'commissions', row: c.row, code: 'unknown_invoice', subject: c.invoiceRef });
    if (recorded && known.commissionOf) {
      const stored = known.commissionOf.get(sameKey(c.invoiceRef)) ?? null;
      const before = stored?.beforeRefund ?? null;
      const sameAmount = stored !== null && (stored.amountMinor === c.amountMinor || before === c.amountMinor);
      const sameStatus = stored !== null && (stored.status === c.status || (before !== null && stored.status === 'REJECTED' && c.status !== 'PAID'));
      const same = stored !== null && sameAmount && sameStatus && (c.status !== 'PAID' || stored.paid);
      if (!same) issues.push({ sheet: 'commissions', row: c.row, code: 'commission_differs', subject: c.invoiceRef });
    }
    if (inv && sameKey(inv.customerRef) !== sameKey(c.customerRef)) issues.push({ sheet: 'commissions', row: c.row, code: 'commission_other_customer', subject: c.invoiceRef });
    // A recorded invoice given back since (#4739) keeps its history row: it was paid.
    if (inv && !inv.paid && !(inv.refunded && recorded)) issues.push({ sheet: 'commissions', row: c.row, code: 'commission_unpaid_invoice', subject: c.invoiceRef });
    const owner = customerOf.get(sameKey(c.customerRef));
    if (owner !== undefined && owner !== sameKey(c.partnerCode)) issues.push({ sheet: 'commissions', row: c.row, code: 'customer_other_partner', subject: c.customerRef });
    if (c.status === 'PAID' && !c.payoutRef) issues.push({ sheet: 'commissions', row: c.row, code: 'paid_without_payout', subject: 'payout_ref' });
    if (c.status !== 'PAID' && c.payoutRef) issues.push({ sheet: 'commissions', row: c.row, code: 'payout_on_unpaid', subject: 'payout_ref' });
    if (c.payoutRef) {
      const payout = payoutBy.get(sameKey(c.payoutRef));
      if (!payout) issues.push({ sheet: 'commissions', row: c.row, code: 'unknown_payout', subject: c.payoutRef });
      else if (sameKey(payout.partnerCode) !== sameKey(c.partnerCode)) issues.push({ sheet: 'commissions', row: c.row, code: 'payout_other_partner', subject: c.payoutRef });
      payoutSum.set(sameKey(c.payoutRef), (payoutSum.get(sameKey(c.payoutRef)) ?? 0) + c.amountMinor);
    }
  }
  const commissionsOf = new Map<string, ImportCommission[]>();
  for (const c of set.commissions) {
    if (!c.payoutRef) continue;
    const k = sameKey(c.payoutRef);
    commissionsOf.set(k, [...(commissionsOf.get(k) ?? []), c]);
  }
  for (const p of set.payouts) {
    if (!partnerKnown(p.partnerCode)) issues.push({ sheet: 'payouts', row: p.row, code: 'unknown_partner', subject: p.partnerCode });
    const sum = payoutSum.get(sameKey(p.ref));
    if (sum === undefined) issues.push({ sheet: 'payouts', row: p.row, code: 'payout_empty', subject: p.ref });
    // What was transferred plus the debt it was reduced by (#4740) = its commissions.
    else if (sum !== p.amountMinor + (p.deductedMinor ?? 0)) issues.push({ sheet: 'payouts', row: p.row, code: 'payout_sum', subject: p.ref });
    // A payout is known by its commissions: all of them recorded (a repeat delivery)
    // or none. A half-recorded one is a conflict an admin must look at.
    const mine = commissionsOf.get(sameKey(p.ref)) ?? [];
    const recorded = mine.filter((c) => known.invoices.has(sameKey(c.invoiceRef))).length;
    if (recorded > 0 && recorded < mine.length) issues.push({ sheet: 'payouts', row: p.row, code: 'payout_partly_recorded', subject: p.ref });
  }
  return issues;
}

export interface PartnerTotal {
  code: string;
  name: string | null;
  paidMinor: number;
  openMinor: number;
}

/**
 * Per partner, what the file's commissions add up to (#4568): paid and still owed.
 * The admin compares them with the previous system's own totals before importing;
 * a row missing from the export shows here and nowhere else.
 */
export function partnerTotals(set: Pick<DataSet, 'partners' | 'commissions'>): PartnerTotal[] {
  const names = new Map(set.partners.map((p) => [sameKey(p.code), p]));
  const totals = new Map<string, PartnerTotal>();
  for (const c of set.commissions) {
    const key = sameKey(c.partnerCode);
    const known = names.get(key);
    const total = totals.get(key) ?? { code: known?.code ?? c.partnerCode, name: known?.name ?? null, paidMinor: 0, openMinor: 0 };
    if (c.status === 'PAID') total.paidMinor += c.amountMinor;
    else total.openMinor += c.amountMinor;
    totals.set(key, total);
  }
  return [...totals.values()].sort((a, b) => (a.code < b.code ? -1 : 1));
}

/**
 * A recorded invoice whose month the file now counts differently (#4738): its
 * first payment was priced with another count — a free part added later, or a
 * corrected count. The commission is never repriced by an import; the row says
 * so, and a person decides.
 */
export function recordedCountDiffers(inv: Pick<ImportInvoice, 'transactionCount' | 'freeTransactionCount'>, recorded: readonly RecordedInvoicePart[]): boolean {
  const stored = recorded[0]?.transactionCount ?? null;
  const priced = pricedTransactionCount(inv);
  return stored !== null && priced !== null && stored !== priced;
}

/**
 * How one invoice is taken (#4080). New: not paid → SKIP (a later delivery that
 * says PAID brings it); with a commission row, or paid on or before the cut-off
 * day → HISTORIC (stored as it was, the commission only if the file gives one);
 * after it → CALCULATED by the programme's rules. Already recorded (#4238): the
 * same total, or a row that is not paid → UNCHANGED; a larger total → the
 * difference is one more payment, HISTORIC_DIFFERENCE up to the cut-off day and
 * DIFFERENCE after it; REFUNDED, or a smaller total → REFUND, what was given back
 * (#3475); a smaller one than was typed by hand → DECREASED, for a person to judge.
 */
export type InvoiceTreatment = 'UNCHANGED' | 'NOT_PAID' | 'HISTORIC' | 'CALCULATED' | 'DIFFERENCE' | 'HISTORIC_DIFFERENCE' | 'REFUND' | 'DECREASED';
export function invoiceTreatment(
  inv: ImportInvoice,
  opts: { recorded: readonly RecordedInvoicePart[]; hasCommission: boolean; cutoff: Date | null },
): { treatment: InvoiceTreatment; differenceMinor: number | null } {
  const as = (treatment: InvoiceTreatment, differenceMinor: number | null = null) => ({ treatment, differenceMinor });
  const beforeCutoff = opts.cutoff !== null && inv.paidAt.getTime() <= opts.cutoff.getTime();
  if (opts.recorded.length > 0) {
    // A refund total in the file (#4739): only what is new since the last delivery.
    const refundTotal = inv.refundedMinor ?? null;
    if (refundTotal !== null) {
      const ours = opts.recorded.every((p) => p.customerKey === sameKey(inv.customerRef));
      const already = opts.recorded.reduce((sum, p) => sum + (p.refundedMinor ?? 0), 0);
      const added = refundTotal - already;
      if (ours && added > 0) return as('REFUND', added);
      if (inv.refunded) return as('UNCHANGED');
    }
    if (inv.refunded) {
      const ours = opts.recorded.every((p) => p.customerKey === sameKey(inv.customerRef));
      const left = opts.recorded.reduce((sum, p) => sum + p.amountMinor - (p.refundedMinor ?? 0), 0);
      return ours && left > 0 ? as('REFUND', left) : as('UNCHANGED');
    }
    if (!inv.paid) return as('UNCHANGED');
    const difference = invoiceDifference(opts.recorded, { customerKey: sameKey(inv.customerRef), paidMinor: inv.paidMinor });
    if (difference.kind === 'DECREASED') return difference.refundMinor === null ? as('DECREASED') : as('REFUND', difference.refundMinor);
    if (difference.kind === 'DIFFERENCE') return as(beforeCutoff ? 'HISTORIC_DIFFERENCE' : 'DIFFERENCE', difference.amountMinor);
    return as('UNCHANGED');
  }
  if (!inv.paid) return as('NOT_PAID');
  return as(opts.hasCommission || beforeCutoff ? 'HISTORIC' : 'CALCULATED');
}
