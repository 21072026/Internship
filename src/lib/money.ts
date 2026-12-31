// How a published amount is written (#1730).
//
// Separate from src/lib/plans.ts on purpose: that file decides WHAT we sell and
// for how much, this one only decides how a number is spelled. Keeping them
// apart is what lets the pricing page carry no currency literal of its own —
// the acceptance criterion for #1730 is that grepping the page for a currency
// symbol finds nothing, because every amount arrives already formatted.
//
// PURE: no clock, no locale side-channel, no Intl. Hand-rolled rather than
// `Intl.NumberFormat` because the group separator has to be byte-stable — an
// e2e spec pins a published annual total as a string on the rendered page, and
// ICU builds differ between the Alpine container, the GitHub runner and a
// developer's machine (they also disagree on whether tr-TR writes EUR before
// or after the amount). Three locales, two rules, one unit test.

import type { Locale } from '@/i18n/config';

const EUR = '€';
// A non-breaking space before the trailing symbol: "1.788 €" must never wrap
// onto two lines in a narrow plan column.
const NBSP = ' ';

// en groups with a comma and decimalises with a dot; tr and de do the
// opposite. de and tr both put the symbol after the amount, en before it.
const RULES: Record<Locale, { group: string; decimal: string; symbolFirst: boolean }> = {
  en: { group: ',', decimal: '.', symbolFirst: true },
  tr: { group: '.', decimal: ',', symbolFirst: false },
  de: { group: '.', decimal: ',', symbolFirst: false },
};

function rules(locale: Locale) {
  return RULES[locale] ?? RULES.en;
}

/** Group the integer part of an already-stringified, non-negative number. */
function group(intPart: string, sep: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

function withSymbol(body: string, locale: Locale): string {
  const r = rules(locale);
  return r.symbolFirst ? `${EUR}${body}` : `${body}${NBSP}${EUR}`;
}

/**
 * A whole-EUR amount: `formatEur(1788, 'de')` → `"1.788 €"`.
 *
 * Every published plan price in src/lib/plans.ts is a whole number of euros,
 * so this never prints ",00" — a price column reading "1.788,00 €" spends two
 * characters saying the cents are zero.
 */
export function formatEur(amountEur: number, locale: Locale): string {
  const rounded = Math.round(amountEur);
  const body = group(String(Math.abs(rounded)), rules(locale).group);
  return withSymbol(rounded < 0 ? `-${body}` : body, locale);
}

/**
 * A cent amount, always with both decimals: `formatEurCents(120, 'en')` →
 * `"€1.20"`. Used for the overage rate, which is the one figure on the page
 * below a euro — dropping its decimals would print "€1" for €1.20.
 */
export function formatEurCents(cents: number, locale: Locale): string {
  return withSymbol(centsBody(cents, locale), locale);
}

/** The signed `1.234,50` body of a two-decimal minor-unit amount. */
function centsBody(cents: number, locale: Locale): string {
  const r = rules(locale);
  const rounded = Math.round(cents);
  const abs = Math.abs(rounded);
  const body = `${group(String(Math.floor(abs / 100)), r.group)}${r.decimal}${String(abs % 100).padStart(2, '0')}`;
  return rounded < 0 ? `-${body}` : body;
}

/**
 * A minor-unit amount in ANY two-decimal currency (#2422): EUR through
 * `formatEurCents` (so a euro reads exactly as it does on the pricing page),
 * anything else with its ISO code where the symbol would go —
 * `formatMinorAmount(4990, 'CHF', 'de')` → `"49,90 CHF"`, `'en'` → `"CHF 49.90"`.
 *
 * TWO DECIMALS ONLY, deliberately: every currency a deal value may carry
 * (`DEAL_VALUE_CURRENCIES` in src/lib/dealValue.ts) has two. A zero-decimal
 * currency such as JPY would print 100× too large here, which is why that list
 * is closed rather than "any ISO code".
 */
export function formatMinorAmount(amountMinor: number, currency: string, locale: Locale): string {
  const code = currency.trim().toUpperCase();
  if (code === 'EUR') return formatEurCents(amountMinor, locale);
  const body = centsBody(amountMinor, locale);
  return rules(locale).symbolFirst ? `${code}${NBSP}${body}` : `${body}${NBSP}${code}`;
}

/**
 * A published PRICE held in minor units (#2927), in any two-decimal currency:
 * a whole amount prints without decimals, anything with cents prints both
 * (through `formatMinorAmount`). For EUR a whole amount goes through
 * `formatEur`, so a price list kept in minor units reads exactly as the
 * whole-euro constants always did — `formatMinorPrice(9900, 'EUR', 'de')` →
 * `"99 €"`; `formatMinorPrice(9900, 'CHF', 'en')` → `"CHF 99"`;
 * `formatMinorPrice(4990, 'CHF', 'de')` → `"49,90 CHF"`.
 */
export function formatMinorPrice(amountMinor: number, currency: string, locale: Locale): string {
  const rounded = Math.round(amountMinor);
  if (rounded % 100 !== 0) return formatMinorAmount(rounded, currency, locale);
  const code = currency.trim().toUpperCase();
  const whole = rounded / 100;
  if (code === 'EUR') return formatEur(whole, locale);
  const body = group(String(Math.abs(whole)), rules(locale).group);
  const signed = whole < 0 ? `-${body}` : body;
  return rules(locale).symbolFirst ? `${code}${NBSP}${signed}` : `${signed}${NBSP}${code}`;
}

/**
 * Money typed by a person or a spreadsheet → integer minor units (never a
 * float). Accepts `1.234,50` and `1,234.50` — the same file carries both when
 * Excel has seen two locales — by treating the LAST separator as the decimal
 * point; a trailing group of exactly three digits is a thousands group.
 * `null` for an empty string, `NaN` for anything that is not an amount.
 *
 * Moved here from src/lib/marketingImport.ts (#2422), which re-exports it: the
 * deal-value editor parses what a rep types with the same rule the importer
 * applies to the `mrr` column, so one value never parses two ways.
 */
export function parseMinorUnits(raw: string): number | null {
  const text = raw.trim();
  if (!text) return null;
  const cleaned = text.replace(/[^\d.,-]/g, '');
  if (!/^-?[\d.,]+$/.test(cleaned) || !/\d/.test(cleaned)) return NaN;
  const lastSep = Math.max(cleaned.lastIndexOf('.'), cleaned.lastIndexOf(','));
  const tail = lastSep >= 0 ? cleaned.slice(lastSep + 1) : '';
  // A trailing group of exactly 1-2 digits is a decimal fraction; 3 is a
  // thousands group ("1.234" is one thousand two hundred thirty-four euro).
  const hasFraction = lastSep >= 0 && tail.length > 0 && tail.length <= 2;
  const whole = (hasFraction ? cleaned.slice(0, lastSep) : cleaned).replace(/[.,]/g, '');
  const fraction = hasFraction ? tail.padEnd(2, '0') : '00';
  const value = Number(`${whole}${fraction}`);
  return Number.isSafeInteger(value) ? value : NaN;
}

/**
 * A number typed into a calculator field, by the rule above: "20.000" and
 * "20,000" are twenty thousand, "12,5" is twelve and a half. `null` when the
 * field is empty, negative or not a number.
 */
export function parseTypedNumber(raw: string): number | null {
  if (/\p{L}/u.test(raw)) return null;
  const hundredths = parseMinorUnits(raw);
  return hundredths === null || Number.isNaN(hundredths) || hundredths < 0 ? null : hundredths / 100;
}

/**
 * A rate that is already in percent points: `formatRate(12.5, 'de')` →
 * `"12,5 %"`. German and Turkish typography differ here and both are wrong in
 * the other's form — de writes a space before the sign, tr writes the sign
 * first ("%50"), en writes neither.
 */
export function formatRate(points: number, locale: Locale, maxDecimals = 1): string {
  const n = formatDecimal(points, locale, maxDecimals);
  if (locale === 'tr') return n.startsWith('-') ? `-%${n.slice(1)}` : `%${n}`;
  if (locale === 'de') return `${n}${NBSP}%`;
  return `${n}%`;
}

/** A whole-percent rate from its decimal share: `formatPercent(0.5, 'de')` → `"50 %"`. */
export function formatPercent(share: number, locale: Locale): string {
  return formatRate(Math.round(share * 100), locale, 0);
}

/** A score with exactly one decimal, so a column of them lines up: `formatScore(4, 'tr')` → `"4,0"`. */
export function formatScore(value: number, locale: Locale): string {
  return value.toFixed(1).replace('.', rules(locale).decimal);
}

/**
 * A small decimal, with the locale's decimal separator and no trailing zero:
 * `formatDecimal(2.5, 'de')` → `"2,5"`, `formatDecimal(2, 'de')` → `"2"`.
 *
 * This exists because the annual saving is also published in months, and that
 * figure is genuinely fractional — Program is 2.5 months free. Routing it
 * through formatCount() instead would round it to 3 and overstate the discount
 * by half a month on a public page, which is the bug this function was added
 * to fix rather than a hypothetical.
 */
export function formatDecimal(value: number, locale: Locale, maxDecimals = 1): string {
  const r = rules(locale);
  const factor = 10 ** maxDecimals;
  const rounded = Math.round(value * factor) / factor;
  const [intPart, decPart] = String(Math.abs(rounded)).split('.');
  const body = decPart ? `${group(intPart, r.group)}${r.decimal}${decPart}` : group(intPart, r.group);
  return rounded < 0 ? `-${body}` : body;
}

/**
 * A count that is either a number or "unlimited" — a plan limit of `null`.
 * The unlimited word is the caller's (it is translated); this only decides how
 * the number itself is grouped, so a 10 000-recipient cap reads correctly in
 * all three locales.
 */
export function formatCount(value: number | null, locale: Locale, unlimitedLabel: string): string {
  if (value == null) return unlimitedLabel;
  return group(String(Math.round(value)), rules(locale).group);
}
