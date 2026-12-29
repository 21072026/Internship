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
