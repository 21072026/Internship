// What the affiliate imports read from a cell: an amount, a partner's special
// terms, and when two references are the same one (docs/affiliate-module.md
// § Unified data import). PURE and dependency-free, unit-tested in
// scripts/test/affiliate-import-cells.test.mjs. Used by the workbook import
// (affiliateDataImportRule.ts) and the monthly invoice import
// (affiliateInvoiceImportRule.ts).
//
// Amounts are euros in one of a few unambiguous shapes ("19,99", "19.99",
// "1.234,56", "1,234.56", "1 234,56", "1234"); anything else (four decimals, an
// exponent, a sign, a stray letter) is refused rather than guessed.

import { parseCalendarDay } from './calendarDay';
import { parseTermPeriod } from './affiliatePartnerTermsRule';

const TERMS_COLUMNS = ['special_from', 'special_percent', 'special_switch_at_customer', 'special_window_months', 'special_until', 'after_counter'] as const;

export type TermIssueCode =
  | 'invalid_date'
  | 'invalid_terms' // a special-terms value the term periods refuse (#4076)
  | 'terms_without_from' // special values without special_from
  | 'until_before_from';

/** One term period as the writer hands it to addPartnerTerms(): the day as written. */
export interface ImportTermPeriod {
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
export function readTermColumns(get: (column: string) => string): { periods: ImportTermPeriod[]; issues: { subject: string; code: TermIssueCode }[] } {
  const issues: { subject: string; code: TermIssueCode }[] = [];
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

  const periods: ImportTermPeriod[] = [
    { effectiveFrom: raw.special_from, kind: 'SPECIAL', percentBps: special.period.percentBps, switchAtCustomer: special.period.switchAtCustomer, windowMonths: special.period.windowMonths, counter: 'CONTINUE' },
  ];
  if (until) {
    const next = new Date(until.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    periods.push({ effectiveFrom: next, kind: 'STANDARD', percentBps: null, switchAtCustomer: null, windowMonths: null, counter: counter as 'CONTINUE' | 'RESTART' | 'RESUME' });
  }
  return { periods, issues };
}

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

// Plain ("1234", "19,99", "19.99") or grouped by thousands ("1.234,56",
// "1,234.56", "1 234,56", "1'234.56") — the group and the decimal mark differ.
const PLAIN_AMOUNT = /^(\d+)(?:[.,](\d{1,2}))?$/;
const GROUPED_AMOUNT = /^(\d{1,3}(?:([.,\u00A0\u202F' ])\d{3})+)(?:([.,])(\d{1,2}))?$/;

/** Minor units of an amount in one of the shapes above; null for anything else. */
export function parseImportAmount(raw: string): number | null {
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
