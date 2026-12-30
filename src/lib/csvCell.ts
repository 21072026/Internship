/**
 * One CSV cell, quoted (RFC 4180), that a spreadsheet cannot run as a formula:
 * a text starting with = + - @ or a tab/CR gets a leading apostrophe, because
 * exports carry names and notes other people typed. A number stays a number,
 * and so does a text made only of digits and number punctuation (a phone
 * number, an amount): there is nothing in it to execute.
 */
export function csvCell(value: unknown): string {
  let text = value instanceof Date ? value.toISOString() : String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text) && !/^[+-][\d\s().,/%-]*$/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

// Excel splits a CSV on the list separator of its language and reads numbers with that
// language's decimal sign. A German or Turkish one shows a comma-separated file in a single
// column and turns 12.5 into a date. So every file a person downloads is written for the
// language they read the app in.
const decimalComma = (locale: string) => locale !== 'en';

/** What stands between two cells of a file for this reader. */
export const csvSeparator = (locale: string) => (decimalComma(locale) ? ';' : ',');

/** A number written with a point ("12.5", "0.000120"), as this reader's spreadsheet reads it. */
export const csvDecimal = (value: string, locale: string) => (decimalComma(locale) ? value.replace('.', ',') : value);

/** One line of a file for this reader; numbers and percentages get their decimal sign. */
export function csvRow(cells: readonly unknown[], locale: string): string {
  return cells
    .map((v) => {
      const decimal = typeof v === 'number' || (typeof v === 'string' && /^-?\d+\.\d+%$/.test(v));
      return csvCell(decimal ? csvDecimal(String(v), locale) : v);
    })
    .join(csvSeparator(locale));
}

/** An instant as a spreadsheet reads it as a date: "2026-12-30 21:05", in UTC (the column says so). */
export const csvTime = (value: Date | null | undefined) => (value ? value.toISOString().slice(0, 16).replace('T', ' ') : '');
