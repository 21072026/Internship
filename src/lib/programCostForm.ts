// What the programme cost form (#4364) turns typed text into. Pure, unit-tested
// in scripts/test/program-cost-form.test.mjs.

import { parseMinorUnits } from '@/lib/money';

/** MySQL INT, the column's own limit (see api/admin/program-costs). */
const INT_MAX = 2_147_483_647;

/** Decimals of `currency` (2 for EUR, 0 for JPY); 2 for a code Intl refuses. */
export function currencyDigits(currency: string): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/**
 * A typed amount in minor units, or null when it is empty, not an amount, zero,
 * or beyond what the column holds. A negative amount is a refund or correction.
 */
export function parseCostAmount(raw: string, currency: string): number | null {
  // parseMinorUnits() drops what is not a digit or separator; "12 months" is
  // not an amount, so letters are refused before it.
  if (/\p{L}/u.test(raw)) return null;
  const hundredths = parseMinorUnits(raw);
  if (hundredths === null || Number.isNaN(hundredths)) return null;
  const minor = Math.round((hundredths / 100) * 10 ** currencyDigits(currency));
  return minor === 0 || Math.abs(minor) > INT_MAX ? null : minor;
}

/** The stored amount as the form shows it, in a shape parseCostAmount() reads back unchanged. */
export function amountText(amountMinor: number, currency: string, locale: string): string {
  const digits = currencyDigits(currency);
  return new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false }).format(amountMinor / 10 ** digits);
}

/** First and last day of the month `day` (YYYY-MM-DD) is in. */
export function monthOf(day: string): { start: string; end: string } {
  const [y, m] = day.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const prefix = day.slice(0, 7);
  return { start: `${prefix}-01`, end: `${prefix}-${String(last).padStart(2, '0')}` };
}
