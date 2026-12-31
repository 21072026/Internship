// Which column of somebody's file is which field (#4371). A declared list of
// fields with the names they go by, a match on the header row, and — after the
// admin corrected it — the same table with the names the engine reads. Pure:
// the browser maps before it sends, the server matches a pasted list itself.
import { parseDelimited, type ParsedTable } from './importPreview';
import { transliterate } from './transliterate';
import { toCsv } from './importFile';

export interface ImportColumn {
  field: string;
  /** The name the import engine reads. */
  header: string;
  aliases: readonly string[];
  required?: boolean;
  /** Beside a column with one of the aliases, the plain header ("Name") means this other field: the person, not the company. */
  headerElse?: string;
}

/** `field` → position in the file, or null when no column carries it. */
export type ColumnMapping = Record<string, number | null>;

/** "E-Mail-Adresse", "e mail adresse" and "E_MAIL_ADRESSE" are one name. */
export const headerKey = (name: string) => transliterate(name.replace(/ß/g, 'ss')).toLowerCase().replace(/[^a-z0-9]+/g, '');

/** The columns recognised by name: the exact header first, then the other spellings. One column is one field. */
export function matchColumns(header: readonly string[], columns: readonly ImportColumn[]): ColumnMapping {
  const keys = header.map(headerKey);
  const used = new Set<number>();
  const mapping: ColumnMapping = Object.fromEntries(columns.map((c) => [c.field, null]));
  const matchedAt = (c: ImportColumn) => keys.findIndex((k) => [c.header, ...c.aliases].some((n) => headerKey(n) === k));
  const claim = (column: ImportColumn, name: string) => {
    const at = keys.findIndex((k, i) => k === headerKey(name) && !used.has(i));
    if (at < 0 || mapping[column.field] !== null) return;
    mapping[column.field] = at;
    used.add(at);
  };
  for (const column of columns) {
    const other = columns.find((c) => c.field === column.headerElse);
    // Only when the file has no name of its own for the other field.
    if (!other || matchedAt(other) >= 0 || !keys.includes(headerKey(column.header))) continue;
    for (const alias of column.aliases) claim(column, alias);
    if (mapping[column.field] !== null) claim(other, column.header);
  }
  for (const column of columns) claim(column, column.header);
  for (const column of columns) for (const alias of column.aliases) claim(column, alias);
  return mapping;
}

/**
 * The table with the engine's own names on the mapped columns. Every other
 * column keeps its name — the engine may know it by a spelling only this
 * organization uses — unless that name now belongs to a mapped one or to a field
 * the admin switched off.
 */
export function applyMapping(text: string, columns: readonly ImportColumn[], mapping: ColumnMapping): string {
  const table = parseDelimited(text);
  const known = new Set(columns.flatMap((c) => [c.header, ...c.aliases]).map(headerKey));
  const names = table.header.map((h) => (known.has(headerKey(h)) ? '' : h));
  for (const column of columns) {
    const at = mapping[column.field];
    if (at !== null && at !== undefined && at < names.length) names[at] = column.header;
  }
  // One name beside blanks reads as a title above the table (`parseDelimited`): keep the row a header.
  if (names.filter(Boolean).length === 1) names.forEach((n, i) => { if (!n) names[i] = '-'; });
  const width = names.length;
  return toCsv([names, ...table.rows.map((r) => Array.from({ length: width }, (_, i) => r.values[i] ?? ''))]);
}

/** "Angebot" and "ANGEBOT " are one word of a list. */
export const wordKey = (word: string) => word.trim().toLowerCase();

/**
 * One column's cells in the engine's words: `words` goes from `wordKey(cell)` to
 * what the engine reads, '' for an empty cell. A cell nobody translated stays.
 */
export function translateColumn(text: string, header: string, words: Readonly<Record<string, string>>): string {
  if (Object.keys(words).length === 0) return text;
  const table = parseDelimited(text);
  const at = table.header.findIndex((h) => headerKey(h) === headerKey(header));
  if (at < 0) return text;
  return toCsv([
    table.header,
    ...table.rows.map((r) =>
      table.header.map((_, i) => {
        const cell = r.values[i] ?? '';
        return i === at && Object.hasOwn(words, wordKey(cell)) ? words[wordKey(cell)] : cell;
      }),
    ),
  ]);
}

/** Does the first line name columns? A line with an address or without any known name is data. */
export function hasHeaderRow(table: Pick<ParsedTable, 'header'>, columns: readonly ImportColumn[]): boolean {
  return !table.header.some((h) => /\S@\S/.test(h)) && Object.values(matchColumns(table.header, columns)).some((at) => at !== null);
}
