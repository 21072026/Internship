// Rows of numbers in a mail. A mail client gives a table no scroll box, so every
// column past the width of a phone widens the whole mail and is off the screen.
// Pure; pinned by e2e/mail-html.unit.spec.ts.

import { escapeHtml as esc } from '@/lib/escapeHtml';

/** The widest table that still fits 360 px with a name and short numbers. */
export const MAIL_TABLE_COLUMNS = 3;

/** "Goals: 2 · Meetings: 1", wrapping between the pairs and never inside one. */
export function numbersLine(pairs: [label: string, value: string | number][]): string {
  return pairs
    // The dot stays with the value before it, so no line begins with one.
    .map(([label, value], i) => `<span style="display:inline-block;">${esc(label)}: <strong>${esc(String(value))}</strong>${i < pairs.length - 1 ? ' ·' : ''}</span>`)
    .join(' ');
}

/** A report as a mail shows it: a plain table while it fits, else one block per row. */
export function mailReportTable(columns: { label: string }[], body: (string | number)[][]): string {
  const cell = 'padding:4px 12px 4px 0;border-bottom:1px solid #eee;';
  if (columns.length <= MAIL_TABLE_COLUMNS) {
    return `<table style="font-size:14px;border-collapse:collapse;">
          <tr>${columns.map((c) => `<th style="${cell}text-align:left;">${esc(c.label)}</th>`).join('')}</tr>
          ${body.map((r) => `<tr>${r.map((v) => `<td style="${cell}">${esc(String(v))}</td>`).join('')}</tr>`).join('')}
        </table>`;
  }
  const [head, ...rest] = columns;
  return body
    .map((r) => `<div style="font-size:14px;line-height:1.6;padding:8px 0;border-bottom:1px solid #eee;">${esc(head.label)}: <strong>${esc(String(r[0] ?? ''))}</strong><br>${numbersLine(rest.map((c, i) => [c.label, r[i + 1] ?? '']))}</div>`)
    .join('');
}
