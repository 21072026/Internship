// Taking over a previous system's affiliate history (docs/affiliate-module.md, #3118)
// — PURE and dependency-free (scripts/test/affiliate-migration-rule.test.mjs).
//
// Three CSV files: partners, commissions, payouts. This module reads their rows
// (the shared parser in src/lib/importPreview.ts produces the tables) and judges
// the set as a whole. The writer (src/lib/affiliateMigration.ts) runs only a set
// with no issue at all, in one transaction:
//
// - codes are taken verbatim (a number or a slug), compared case-insensitively
//   like the database does;
// - commissions are taken AS RECORDED — amount, status, due day, payout — and
//   never recomputed (they are stored with kind IMPORTED and their payments with
//   source IMPORT, which the payment writer leaves alone);
// - every PAID commission belongs to a payout of the same partner, and a payout's
//   amount is exactly the sum of its commissions;
// - RECONCILIATION: per partner, the PAID sum and the unpaid (PENDING + APPROVED)
//   sum must equal the totals the source reports in the partners file, to the
//   cent. A difference blocks the whole migration.
//
// Amounts are euros in one of a few unambiguous shapes ("19,99", "19.99",
// "1.234,56", "1,234.56", "1 234,56", "1234"); anything else — four decimals, an
// exponent, a sign, a stray letter — is refused rather than guessed, because a
// wrong reading on BOTH sides of the reconciliation would still reconcile. Days
// are YYYY-MM-DD. Files must be UTF-8: a cell holding U+FFFD (what a Windows-1252
// export becomes when read as UTF-8) is refused, since two different names would
// otherwise collapse into one. Clicks are not part of a migration.
//
// A payment's amount is its commission base (#3553): `payment_amount`, or
// `transaction_count` × `unit_price` (the undiscounted gross price per
// transaction), or both when they agree. resolvePaymentBase() decides, the same
// rule as the payment writer; the breakdown is stored beside the base.

import { headerIndex, type ParsedRow, type ParsedTable, type ValidatedRow } from './importPreview';
import { parseCalendarDay } from './calendarDay';
import { PARTNER_CODE_RE } from './affiliateCodeRule';
import { resolvePaymentBase } from './affiliatePaymentBaseRule';
import { parseTermPeriod } from './affiliatePartnerTermsRule';

export const MIGRATION_MAX_ROWS = { partners: 5_000, commissions: 50_000, payouts: 20_000 } as const;
/** The largest amount a column holds (a signed 32-bit INT). */
const MAX_MINOR = 2_147_483_647;
const MAX_REF = 120;
const MAX_CODE = 100;
const MAX_NAME = 160;
const MAX_EMAIL = 191;

export type MigrationFile = 'partners' | 'commissions' | 'payouts';

const TERMS_COLUMNS = ['special_from', 'special_percent', 'special_switch_at_customer', 'special_window_months', 'special_until', 'after_counter'] as const;

export const MIGRATION_COLUMNS: Record<MigrationFile, { required: readonly string[]; optional: readonly string[] }> = {
  partners: {
    required: ['code', 'name', 'paid_total', 'unpaid_total'],
    // The partner's special terms (#4076, term periods #4075): from `special_from`,
    // until `special_until` (then the programme terms, counted per `after_counter`).
    optional: ['email', 'status', 'ended_on', ...TERMS_COLUMNS],
  },
  commissions: {
    // `payment_amount` or the breakdown (`transaction_count` + `unit_price`), per row (#3553).
    required: ['partner_code', 'customer_ref', 'payment_ref', 'payment_date', 'commission_amount', 'status'],
    optional: ['payment_amount', 'transaction_count', 'unit_price', 'due_date', 'payout_ref'],
  },
  payouts: { required: ['payout_ref', 'partner_code', 'amount', 'paid_date'], optional: ['bank_reference'] },
};

export type MigrationIssueCode =
  | 'missing_column'
  | 'too_many_rows'
  | 'encoding'
  | 'required'
  | 'too_long'
  | 'invalid_code'
  // A code with a space (#3550): valid in the old system, never here — the partner needs a new code.
  | 'code_needs_new'
  | 'invalid_email'
  | 'invalid_amount'
  | 'invalid_count' // transaction_count is not a whole number ≥ 1
  | 'amount_mismatch' // payment_amount differs from transaction_count × unit_price
  | 'amount_range' // transaction_count × unit_price is zero or too large
  | 'invalid_date'
  | 'future_date'
  | 'invalid_status'
  | 'ended_on_required'
  | 'ended_on_without_termination'
  | 'payout_before_payment'
  | 'duplicate'
  | 'unknown_partner'
  | 'unknown_payout'
  | 'payout_other_partner'
  | 'paid_without_payout'
  | 'payout_on_unpaid'
  | 'payout_sum'
  | 'payout_empty'
  | 'customer_two_partners'
  | 'invalid_terms' // a special-terms value the term periods refuse (#4076)
  | 'terms_without_from' // special values without special_from
  | 'until_before_from'
  | 'reconciliation';

export interface MigrationIssue {
  file: MigrationFile;
  /** 1-based data row; null for a whole-file or per-partner issue. */
  row: number | null;
  code: MigrationIssueCode;
  /** The column, or the partner code / payout ref the issue is about. */
  subject?: string;
}

export type PartnerStatus = 'ACTIVE' | 'SUSPENDED' | 'TERMINATED';
export type CommissionStatus = 'PENDING' | 'APPROVED' | 'PAID' | 'REJECTED';

export interface MigrationPartner {
  row: number;
  code: string;
  displayName: string;
  contactEmail: string | null;
  status: PartnerStatus;
  noticeEffectiveAt: Date | null;
  paidMinor: number;
  unpaidMinor: number;
  /** The partner's term periods (#4076), oldest first; empty = the programme terms. */
  termPeriods: MigrationTermPeriod[];
}

/** One term period as the writer hands it to addPartnerTerms(): the day as written. */
export interface MigrationTermPeriod {
  effectiveFrom: string;
  kind: 'STANDARD' | 'SPECIAL';
  percentBps: number | null;
  switchAtCustomer: number | null;
  windowMonths: number | null;
  counter: 'CONTINUE' | 'RESTART' | 'RESUME';
}

/**
 * The special-terms columns of one partner row (#4076). Empty = no periods. A
 * special period starts on `special_from` with whichever of the three values are
 * given (empty = the programme's); `special_until` (inclusive) ends it with a
 * programme-terms period from the next day, counted per `after_counter`
 * (CONTINUE, the default, RESTART or RESUME). The values go through the term periods'
 * own gate (parseTermPeriod), so the import accepts exactly what the admin dialog does.
 */
export function readTermColumns(get: (column: string) => string): { periods: MigrationTermPeriod[]; issues: { subject: string; code: MigrationIssueCode }[] } {
  const issues: { subject: string; code: MigrationIssueCode }[] = [];
  const raw = Object.fromEntries(TERMS_COLUMNS.map((c) => [c, get(c).trim()])) as Record<(typeof TERMS_COLUMNS)[number], string>;
  if (TERMS_COLUMNS.every((c) => raw[c] === '')) return { periods: [], issues };

  const from = raw.special_from ? parseCalendarDay(raw.special_from) : null;
  if (!raw.special_from) issues.push({ subject: 'special_from', code: 'terms_without_from' });
  else if (!from) issues.push({ subject: 'special_from', code: 'invalid_date' });
  const until = raw.special_until ? parseCalendarDay(raw.special_until) : null;
  if (raw.special_until && !until) issues.push({ subject: 'special_until', code: 'invalid_date' });
  if (from && until && until.getTime() < from.getTime()) issues.push({ subject: 'special_until', code: 'until_before_from' });
  const counter = (raw.after_counter || 'CONTINUE').toUpperCase();
  if (raw.after_counter && !raw.special_until) issues.push({ subject: 'after_counter', code: 'invalid_terms' });
  if (counter !== 'CONTINUE' && counter !== 'RESTART' && counter !== 'RESUME') issues.push({ subject: 'after_counter', code: 'invalid_terms' });

  // "25" or "25,5" percent → basis points; whole numbers for the other two.
  const percent = raw.special_percent === '' ? null : /^\d{1,3}([.,]\d{1,2})?$/.test(raw.special_percent) ? Math.round(Number(raw.special_percent.replace(',', '.')) * 100) : NaN;
  const whole = (v: string) => (v === '' ? null : /^\d{1,6}$/.test(v) ? Number(v) : NaN);
  const switchAt = whole(raw.special_switch_at_customer);
  const windowMonths = whole(raw.special_window_months);
  const special = parseTermPeriod(
    {
      kind: 'SPECIAL',
      counter: 'CONTINUE',
      percentBps: Number.isNaN(percent) ? 'x' : percent,
      switchAtCustomer: Number.isNaN(switchAt) ? 'x' : switchAt,
      windowMonths: Number.isNaN(windowMonths) ? 'x' : windowMonths,
    },
    from ?? new Date(0),
  );
  const column: Record<string, string> = { percentBps: 'special_percent', switchAtCustomer: 'special_switch_at_customer', windowMonths: 'special_window_months', kind: 'special_percent' };
  if (!special.ok) {
    for (const subject of new Set(special.issues.map((i) => column[i.field] ?? i.field))) issues.push({ subject, code: 'invalid_terms' });
  }
  if (issues.length > 0 || !special.ok) return { periods: [], issues };

  const periods: MigrationTermPeriod[] = [
    { effectiveFrom: raw.special_from, kind: 'SPECIAL', percentBps: special.period.percentBps, switchAtCustomer: special.period.switchAtCustomer, windowMonths: special.period.windowMonths, counter: 'CONTINUE' },
  ];
  if (until) {
    const next = new Date(until.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    periods.push({ effectiveFrom: next, kind: 'STANDARD', percentBps: null, switchAtCustomer: null, windowMonths: null, counter: counter as 'CONTINUE' | 'RESTART' | 'RESUME' });
  }
  return { periods, issues };
}

export interface MigrationCommission {
  row: number;
  partnerCode: string;
  customerRef: string;
  paymentRef: string;
  paymentAmountMinor: number;
  /** The breakdown, when the row gave one (#3553); both or neither. */
  transactionCount: number | null;
  unitPriceMinor: number | null;
  receivedAt: Date;
  amountMinor: number;
  status: CommissionStatus;
  dueAt: Date;
  payoutRef: string | null;
}

export interface MigrationPayout {
  row: number;
  ref: string;
  partnerCode: string;
  amountMinor: number;
  paidAt: Date;
  reference: string | null;
}

export interface ReconciliationRow {
  code: string;
  expectedPaidMinor: number;
  expectedUnpaidMinor: number;
  paidMinor: number;
  unpaidMinor: number;
  ok: boolean;
}

const PARTNER_STATUSES: readonly PartnerStatus[] = ['ACTIVE', 'SUSPENDED', 'TERMINATED'];
const COMMISSION_STATUSES: readonly CommissionStatus[] = ['PENDING', 'APPROVED', 'PAID', 'REJECTED'];

/**
 * The key two values are the same under. The database compares references with
 * utf8mb4_unicode_ci — case- AND accent-insensitive, ß = ss — so two values it
 * would call equal must be one key here, or a set that passes this check fails
 * the unique index on write.
 */
export const sameKey = (value: string) =>
  value
    .trim()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ß/g, 'ss')
    .toLowerCase();

/** A row read from a non-UTF-8 file (see the header). */
export const hasEncodingDamage = (row: ParsedRow) => row.values.some((v) => v.includes('\uFFFD'));

export function missingColumns(file: MigrationFile, header: string[]): string[] {
  return MIGRATION_COLUMNS[file].required.filter((c) => headerIndex(header, c) < 0);
}

/** Reads one row's cells by column name. */
function cells(header: string[], row: ParsedRow) {
  return (name: string) => {
    const i = headerIndex(header, name);
    return i < 0 ? '' : (row.values[i] ?? '').trim();
  };
}

type Field<T> = { ok: true; value: T } | { ok: false; code: MigrationIssueCode };

// Plain ("1234", "19,99", "19.99") or grouped by thousands ("1.234,56",
// "1,234.56", "1 234,56", "1'234.56") — the group and the decimal mark differ.
const PLAIN_AMOUNT = /^(\d+)(?:[.,](\d{1,2}))?$/;
const GROUPED_AMOUNT = /^(\d{1,3}(?:([.,\u00A0\u202F' ])\d{3})+)(?:([.,])(\d{1,2}))?$/;

/** Minor units of an amount in one of the shapes above; null for anything else. */
export function parseMigrationAmount(raw: string): number | null {
  const text = raw.trim();
  let whole: string;
  let fraction = '';
  const plain = PLAIN_AMOUNT.exec(text);
  const grouped = plain ? null : GROUPED_AMOUNT.exec(text);
  if (plain) {
    whole = plain[1];
    fraction = plain[2] ?? '';
  } else if (grouped) {
    const [, digits, group, decimal, frac] = grouped;
    if (decimal && decimal === group) return null; // "1.234.56": no decimal mark left
    whole = digits.split(group).join('');
    fraction = frac ?? '';
  } else {
    return null;
  }
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, '0') || '0');
  return Number.isSafeInteger(minor) ? minor : null;
}

function amount(raw: string, allowZero: boolean): Field<number> {
  if (!raw) return { ok: false, code: 'required' };
  const minor = parseMigrationAmount(raw);
  if (minor === null || (!allowZero && minor === 0) || minor > MAX_MINOR) return { ok: false, code: 'invalid_amount' };
  return { ok: true, value: minor };
}

type PaymentBaseCells =
  | { ok: true; amountMinor: number; transactionCount: number | null; unitPriceMinor: number | null }
  | { ok: false; subject: string; code: MigrationIssueCode };

/** A row's commission base from `payment_amount` and/or `transaction_count` × `unit_price` (#3553). */
function readPaymentBase(get: (column: string) => string): PaymentBaseCells {
  const rawAmount = get('payment_amount');
  const rawCount = get('transaction_count');
  const rawPrice = get('unit_price');
  let amountMinor: number | null = null;
  if (rawAmount) {
    const a = amount(rawAmount, false);
    if (!a.ok) return { ok: false, subject: 'payment_amount', code: a.code };
    amountMinor = a.value;
  }
  let transactionCount: number | null = null;
  if (rawCount) {
    if (!/^\d{1,10}$/.test(rawCount) || Number(rawCount) < 1) return { ok: false, subject: 'transaction_count', code: 'invalid_count' };
    transactionCount = Number(rawCount);
  }
  let unitPriceMinor: number | null = null;
  if (rawPrice) {
    const p = amount(rawPrice, true);
    if (!p.ok) return { ok: false, subject: 'unit_price', code: p.code };
    unitPriceMinor = p.value;
  }
  const base = resolvePaymentBase({ amountMinor, transactionCount, unitPriceMinor });
  if (base.ok) return { ok: true, amountMinor: base.amountMinor, transactionCount: base.transactionCount, unitPriceMinor: base.unitPriceMinor };
  switch (base.issue) {
    case 'amount_required':
      return { ok: false, subject: 'payment_amount', code: 'required' };
    case 'incomplete_breakdown':
      return { ok: false, subject: rawCount ? 'unit_price' : 'transaction_count', code: 'required' };
    case 'transaction_count':
      return { ok: false, subject: 'transaction_count', code: 'invalid_count' };
    case 'unit_price':
      return { ok: false, subject: 'unit_price', code: 'invalid_amount' };
    case 'amount_range':
      return { ok: false, subject: 'unit_price', code: 'amount_range' };
    case 'amount_mismatch':
      return { ok: false, subject: 'payment_amount', code: 'amount_mismatch' };
    // Only priceByList() answers these (#3844); the migration never prices by list.
    case 'no_price_list':
    case 'free_month':
      return { ok: false, subject: 'unit_price', code: 'required' };
  }
}

function day(raw: string, now: Date): Field<Date> {
  if (!raw) return { ok: false, code: 'required' };
  const parsed = parseCalendarDay(raw);
  if (!parsed) return { ok: false, code: 'invalid_date' };
  if (parsed.getTime() > now.getTime()) return { ok: false, code: 'future_date' };
  return { ok: true, value: parsed };
}

function text(raw: string, max: number): Field<string> {
  if (!raw) return { ok: false, code: 'required' };
  if (raw.length > max) return { ok: false, code: 'too_long' };
  return { ok: true, value: raw };
}

function code(raw: string): Field<string> {
  const t = text(raw, MAX_CODE);
  if (!t.ok) return t;
  if (PARTNER_CODE_RE.test(t.value)) return t;
  // A space is the one old-system shape we cannot keep (#3550): say so, so the
  // operator gives that partner a new code rather than hunting for a typo.
  return { ok: false, code: /\s/.test(t.value) ? 'code_needs_new' : 'invalid_code' };
}

/** The partners file: every row, or the issues that stop it. */
export function readPartners(table: ParsedTable): { partners: MigrationPartner[]; issues: MigrationIssue[] } {
  const issues: MigrationIssue[] = missingColumns('partners', table.header).map((c) => ({ file: 'partners', row: null, code: 'missing_column', subject: c }));
  if (issues.length > 0) return { partners: [], issues };
  if (table.rows.length > MIGRATION_MAX_ROWS.partners) return { partners: [], issues: [{ file: 'partners', row: null, code: 'too_many_rows' }] };

  const partners: MigrationPartner[] = [];
  for (const r of table.rows) {
    if (hasEncodingDamage(r)) {
      issues.push({ file: 'partners', row: r.row, code: 'encoding' });
      continue;
    }
    const get = cells(table.header, r);
    const bad = (subject: string, c: MigrationIssueCode) => issues.push({ file: 'partners', row: r.row, code: c, subject });
    const c = code(get('code'));
    const name = text(get('name').replace(/\s+/g, ' '), MAX_NAME);
    const rawEmail = get('email').toLowerCase();
    const emailOk = rawEmail === '' || (rawEmail.length <= MAX_EMAIL && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail));
    const rawStatus = (get('status') || 'ACTIVE').toUpperCase();
    const status = PARTNER_STATUSES.find((s) => s === rawStatus);
    const endedRaw = get('ended_on');
    const ended = endedRaw ? parseCalendarDay(endedRaw) : null;
    const paid = amount(get('paid_total'), true);
    const unpaid = amount(get('unpaid_total'), true);
    const before = issues.length;
    if (!c.ok) bad('code', c.code);
    if (!name.ok) bad('name', name.code);
    if (!emailOk) bad('email', 'invalid_email');
    if (!status) bad('status', 'invalid_status');
    if (endedRaw && !ended) bad('ended_on', 'invalid_date');
    if (status === 'TERMINATED' && !endedRaw) bad('ended_on', 'ended_on_required');
    // A notice given but not yet effective is a TERMINATED partner with a future
    // day — never a date silently dropped from an ACTIVE one.
    if (endedRaw && status && status !== 'TERMINATED') bad('ended_on', 'ended_on_without_termination');
    if (!paid.ok) bad('paid_total', paid.code);
    if (!unpaid.ok) bad('unpaid_total', unpaid.code);
    const terms = readTermColumns(get);
    for (const i of terms.issues) bad(i.subject, i.code);
    if (issues.length > before) continue;
    partners.push({
      row: r.row,
      code: (c as { value: string }).value,
      displayName: (name as { value: string }).value,
      contactEmail: rawEmail || null,
      status: status!,
      // Only a termination carries its date; the column means nothing otherwise.
      noticeEffectiveAt: status === 'TERMINATED' ? ended : null,
      paidMinor: (paid as { value: number }).value,
      unpaidMinor: (unpaid as { value: number }).value,
      termPeriods: terms.periods,
    });
  }
  return { partners, issues };
}

/** The payouts file. */
export function readPayouts(table: ParsedTable, now: Date): { payouts: MigrationPayout[]; issues: MigrationIssue[] } {
  const issues: MigrationIssue[] = missingColumns('payouts', table.header).map((c) => ({ file: 'payouts', row: null, code: 'missing_column', subject: c }));
  if (issues.length > 0) return { payouts: [], issues };
  if (table.rows.length > MIGRATION_MAX_ROWS.payouts) return { payouts: [], issues: [{ file: 'payouts', row: null, code: 'too_many_rows' }] };

  const payouts: MigrationPayout[] = [];
  for (const r of table.rows) {
    if (hasEncodingDamage(r)) {
      issues.push({ file: 'payouts', row: r.row, code: 'encoding' });
      continue;
    }
    const get = cells(table.header, r);
    const bad = (subject: string, c: MigrationIssueCode) => issues.push({ file: 'payouts', row: r.row, code: c, subject });
    const ref = text(get('payout_ref'), MAX_REF);
    const partner = code(get('partner_code'));
    const amt = amount(get('amount'), false);
    const paid = day(get('paid_date'), now);
    const bankRef = get('bank_reference');
    const before = issues.length;
    if (!ref.ok) bad('payout_ref', ref.code);
    if (!partner.ok) bad('partner_code', partner.code);
    if (!amt.ok) bad('amount', amt.code);
    if (!paid.ok) bad('paid_date', paid.code);
    if (bankRef.length > MAX_REF) bad('bank_reference', 'too_long');
    if (issues.length > before) continue;
    payouts.push({
      row: r.row,
      ref: (ref as { value: string }).value,
      partnerCode: (partner as { value: string }).value,
      amountMinor: (amt as { value: number }).value,
      paidAt: (paid as { value: Date }).value,
      reference: bankRef || null,
    });
  }
  return { payouts, issues };
}

/**
 * One commissions row — the shape `runImport`'s `validate` hook takes. The key is
 * the payment reference; the reason of a refusal is `<column>:<issue code>`.
 */
export function validateCommissionRow(row: ParsedRow, header: string[], now: Date): ValidatedRow<MigrationCommission> {
  const get = cells(header, row);
  const key = get('payment_ref') || `row-${row.row}`;
  const fail = (subject: string, c: MigrationIssueCode): ValidatedRow<MigrationCommission> => ({ ok: false, row: row.row, key, status: 'ERROR', reason: `${subject}:${c}` });
  if (hasEncodingDamage(row)) return fail('', 'encoding');

  const partner = code(get('partner_code'));
  if (!partner.ok) return fail('partner_code', partner.code);
  const customer = text(get('customer_ref'), MAX_REF);
  if (!customer.ok) return fail('customer_ref', customer.code);
  const payment = text(get('payment_ref'), MAX_REF);
  if (!payment.ok) return fail('payment_ref', payment.code);
  const paymentBase = readPaymentBase(get);
  if (!paymentBase.ok) return fail(paymentBase.subject, paymentBase.code);
  const received = day(get('payment_date'), now);
  if (!received.ok) return fail('payment_date', received.code);
  const commission = amount(get('commission_amount'), true);
  if (!commission.ok) return fail('commission_amount', commission.code);
  const status = COMMISSION_STATUSES.find((s) => s === get('status').toUpperCase());
  if (!status) return fail('status', get('status') ? 'invalid_status' : 'required');
  // The due day is the source's when it has one; otherwise the payment day.
  const dueRaw = get('due_date');
  const due = dueRaw ? parseCalendarDay(dueRaw) : received.value;
  if (!due) return fail('due_date', 'invalid_date');
  const payoutRef = get('payout_ref');
  if (payoutRef.length > MAX_REF) return fail('payout_ref', 'too_long');
  if (status === 'PAID' && !payoutRef) return fail('payout_ref', 'paid_without_payout');
  if (status !== 'PAID' && payoutRef) return fail('payout_ref', 'payout_on_unpaid');

  return {
    ok: true,
    row: row.row,
    key,
    value: {
      row: row.row,
      partnerCode: partner.value,
      customerRef: customer.value,
      paymentRef: payment.value,
      paymentAmountMinor: paymentBase.amountMinor,
      transactionCount: paymentBase.transactionCount,
      unitPriceMinor: paymentBase.unitPriceMinor,
      receivedAt: received.value,
      amountMinor: commission.value,
      status,
      dueAt: due,
      payoutRef: payoutRef || null,
    },
  };
}

/**
 * The cross-file rules and the reconciliation, over rows that each passed their
 * own checks. No issue = the set may be written as it is.
 */
export function checkMigration(input: {
  partners: MigrationPartner[];
  commissions: MigrationCommission[];
  payouts: MigrationPayout[];
}): { issues: MigrationIssue[]; reconciliation: ReconciliationRow[] } {
  const issues: MigrationIssue[] = [];

  const partnerByCode = new Map<string, MigrationPartner>();
  for (const p of input.partners) {
    if (partnerByCode.has(sameKey(p.code))) issues.push({ file: 'partners', row: p.row, code: 'duplicate', subject: p.code });
    else partnerByCode.set(sameKey(p.code), p);
  }

  const payoutByRef = new Map<string, MigrationPayout>();
  for (const p of input.payouts) {
    if (payoutByRef.has(sameKey(p.ref))) issues.push({ file: 'payouts', row: p.row, code: 'duplicate', subject: p.ref });
    else payoutByRef.set(sameKey(p.ref), p);
    if (!partnerByCode.has(sameKey(p.partnerCode))) issues.push({ file: 'payouts', row: p.row, code: 'unknown_partner', subject: p.partnerCode });
  }

  const seenPayments = new Set<string>();
  const customerPartner = new Map<string, string>();
  const payoutSums = new Map<string, number>();
  const payoutLastPayment = new Map<string, number>();
  const totals = new Map<string, { paid: number; unpaid: number }>();
  for (const c of input.commissions) {
    const partnerKey = sameKey(c.partnerCode);
    if (seenPayments.has(sameKey(c.paymentRef))) issues.push({ file: 'commissions', row: c.row, code: 'duplicate', subject: c.paymentRef });
    seenPayments.add(sameKey(c.paymentRef));
    if (!partnerByCode.has(partnerKey)) {
      issues.push({ file: 'commissions', row: c.row, code: 'unknown_partner', subject: c.partnerCode });
      continue;
    }
    // One partner per customer (the database's unique (orgId, externalRef)).
    const owner = customerPartner.get(sameKey(c.customerRef));
    if (owner !== undefined && owner !== partnerKey) issues.push({ file: 'commissions', row: c.row, code: 'customer_two_partners', subject: c.customerRef });
    else customerPartner.set(sameKey(c.customerRef), partnerKey);

    if (c.payoutRef) {
      const payout = payoutByRef.get(sameKey(c.payoutRef));
      if (!payout) issues.push({ file: 'commissions', row: c.row, code: 'unknown_payout', subject: c.payoutRef });
      else if (sameKey(payout.partnerCode) !== partnerKey) issues.push({ file: 'commissions', row: c.row, code: 'payout_other_partner', subject: c.payoutRef });
      else {
        payoutSums.set(sameKey(c.payoutRef), (payoutSums.get(sameKey(c.payoutRef)) ?? 0) + c.amountMinor);
        payoutLastPayment.set(sameKey(c.payoutRef), Math.max(payoutLastPayment.get(sameKey(c.payoutRef)) ?? 0, c.receivedAt.getTime()));
      }
    }

    const t = totals.get(partnerKey) ?? { paid: 0, unpaid: 0 };
    if (c.status === 'PAID') t.paid += c.amountMinor;
    else if (c.status === 'PENDING' || c.status === 'APPROVED') t.unpaid += c.amountMinor;
    totals.set(partnerKey, t);
  }

  for (const p of input.payouts) {
    const sum = payoutSums.get(sameKey(p.ref));
    if (sum === undefined) issues.push({ file: 'payouts', row: p.row, code: 'payout_empty', subject: p.ref });
    else if (sum !== p.amountMinor) issues.push({ file: 'payouts', row: p.row, code: 'payout_sum', subject: p.ref });
    // A transfer cannot pay a payment that had not been made yet.
    if (sum !== undefined && p.paidAt.getTime() < (payoutLastPayment.get(sameKey(p.ref)) ?? 0)) issues.push({ file: 'payouts', row: p.row, code: 'payout_before_payment', subject: p.ref });
  }

  // Over each code's first row only: a duplicate is already an issue of its own.
  const reconciliation: ReconciliationRow[] = [...partnerByCode.values()].map((p) => {
    const t = totals.get(sameKey(p.code)) ?? { paid: 0, unpaid: 0 };
    const ok = t.paid === p.paidMinor && t.unpaid === p.unpaidMinor;
    if (!ok) issues.push({ file: 'partners', row: p.row, code: 'reconciliation', subject: p.code });
    return { code: p.code, expectedPaidMinor: p.paidMinor, expectedUnpaidMinor: p.unpaidMinor, paidMinor: t.paid, unpaidMinor: t.unpaid, ok };
  });

  return { issues, reconciliation };
}
