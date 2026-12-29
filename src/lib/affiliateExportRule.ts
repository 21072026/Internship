// The partner's CSV files (docs/affiliate-module.md § The partner portal): how a
// commission or payout row becomes a line a bookkeeper's spreadsheet reads.
//
// PURE and dependency-free, unit-tested in scripts/test/affiliate-export-rule.test.mjs.
// A German or Turkish Excel splits on the semicolon and reads a decimal comma, an
// English one the opposite; days are ISO, which every one of them reads as a date.

/** The most rows one file carries; a longer list is cut and the response says so. */
export const EXPORT_MAX_ROWS = 10_000;

export const EXPORT_DATASETS = ['commissions', 'payouts'] as const;
export type ExportDataset = (typeof EXPORT_DATASETS)[number];
export const isExportDataset = (v: string): v is ExportDataset => (EXPORT_DATASETS as readonly string[]).includes(v);

/** An amount in minor units, written with integer arithmetic only. */
export interface Money {
  minor: number;
}
export type ExportCell = string | number | Money | null;

const decimalComma = (locale: string) => locale !== 'en';

/**
 * Text that a spreadsheet would run as a formula gets a leading apostrophe: a
 * customer's name comes from another system. Numbers and amounts are ours.
 */
function text(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

export function exportMoney(minor: number, locale: string): string {
  const abs = Math.abs(minor);
  const point = decimalComma(locale) ? ',' : '.';
  return `${minor < 0 ? '-' : ''}${Math.floor(abs / 100)}${point}${String(abs % 100).padStart(2, '0')}`;
}

/** RFC 4180 quoting with a BOM, so Excel opens umlauts and Turkish letters correctly. */
export function exportCsv(header: readonly string[], rows: readonly (readonly ExportCell[])[], locale: string): string {
  const cell = (v: ExportCell) => {
    const s = v === null ? '' : typeof v === 'number' ? String(v) : typeof v === 'string' ? text(v) : exportMoney(v.minor, locale);
    return `"${s.replace(/"/g, '""')}"`;
  };
  const separator = decimalComma(locale) ? ';' : ',';
  return '\uFEFF' + [header, ...rows].map((r) => r.map(cell).join(separator)).join('\r\n');
}
