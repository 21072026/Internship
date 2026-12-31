// One reader for every file an import screen takes (#4371): whatever Excel or
// another system wrote comes out as delimited text, which the page puts into its
// text box and the import engine parses (src/lib/importPreview.ts). So there is
// still one parser, and what is imported is what is on screen.
//
// Browser only. The .xlsx half reads the format itself — a ZIP of XML, both of
// which the browser opens natively — because the `xlsx` package has unpatched
// advisories on its parse path (docs/security-exceptions.md) and is used for
// writing alone.

export type ImportFileProblem = 'old_excel' | 'unreadable' | 'too_large' | 'empty';

export class ImportFileError extends Error {
  readonly code: ImportFileProblem;
  constructor(code: ImportFileProblem) {
    super(`import file: ${code}`);
    this.code = code;
    this.name = 'ImportFileError';
  }
}

export interface ImportFile {
  text: string;
  /** The sheet that was read, when the workbook has more than one. */
  sheet?: string;
  /** Every visible sheet that has rows; only with `allSheets`. */
  sheets?: { name: string; text: string }[];
}

const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** What one part of a workbook may unpack to: a small file can hold gigabytes of zeros. */
const MAX_PART_BYTES = 100 * 1024 * 1024;

/** `allSheets`: for a screen that takes several lists, which a workbook holds one per sheet. */
export async function readImportFile(file: Blob, { allSheets = false }: { allSheets?: boolean } = {}): Promise<ImportFile> {
  if (file.size > MAX_FILE_BYTES) throw new ImportFileError('too_large');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const starts = (...magic: number[]) => magic.every((b, i) => bytes[i] === b);
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) throw new ImportFileError('old_excel');
  if (!starts(0x50, 0x4b, 0x03, 0x04)) return { text: decodeText(bytes) };
  try {
    return await readWorkbook(bytes, allSheets);
  } catch (error) {
    throw error instanceof ImportFileError ? error : new ImportFileError('unreadable');
  }
}

/**
 * Bytes to text. A BOM decides; without one, bytes that are valid UTF-8 are
 * UTF-8 (text in a Windows code page practically never is). The rest is what
 * Excel's plain "CSV" writes on a Turkish or a German Windows: 1254 and 1252
 * differ in six letters, which are ğ, ı, ş and their capitals in the one and
 * Icelandic in the other, so 1254 reads both.
 */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1254').decode(bytes);
  }
}

/** Rows to CSV the shared parser reads back cell for cell. */
export function toCsv(rows: readonly (readonly string[])[]): string {
  return rows.map((row) => row.map((v) => (/[",;\t|\r\n]|^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(',')).join('\n');
}

// ── The ZIP container ────────────────────────────────────────────────────────

async function inflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_PART_BYTES) {
      await reader.cancel();
      throw new ImportFileError('too_large');
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.byteLength;
  }
  return all;
}

/** The parts of a ZIP by name, read from its central directory and unpacked on demand. */
function openZip(bytes: Uint8Array<ArrayBuffer>): (name: string) => Promise<Document | null> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new ImportFileError('unreadable');
  const parts = new Map<string, { method: number; size: number; offset: number }>();
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new ImportFileError('unreadable');
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    parts.set(name.toLowerCase(), { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), offset: view.getUint32(at + 42, true) });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return async (name) => {
    const part = parts.get(name.toLowerCase());
    if (!part) return null;
    const start = part.offset + 30 + view.getUint16(part.offset + 26, true) + view.getUint16(part.offset + 28, true);
    const packed = bytes.subarray(start, start + part.size);
    const xml = new TextDecoder().decode(part.method === 0 ? packed : await inflate(packed));
    // Read only: the XML document is never attached to the page, so nothing in it runs or loads.
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new ImportFileError('unreadable');
    return doc;
  };
}

// ── The workbook ─────────────────────────────────────────────────────────────

const all = (node: Document | Element, tag: string) => [...node.getElementsByTagNameNS('*', tag)];
const relId = (el: Element) => [...el.attributes].find((a) => a.localName === 'id' && a.name !== 'id')?.value ?? '';

/** The text of a shared or inline string: every run, without the phonetic guide. */
const richText = (el: Element) =>
  all(el, 't')
    .filter((t) => t.parentElement?.localName !== 'rPh')
    .map((t) => t.textContent ?? '')
    .join('');

/** Excel's last column is XFD; a reference past it is not a workbook's, and would fill memory with blanks. */
const MAX_COLUMNS = 16_384;

/** "BC12" → 54 (0-based column). */
function columnOf(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/[^A-Z]/gi, '').toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

const DATE_FORMAT_IDS = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58]);

/** Does a number format show a calendar day? Quoted text, escapes and [colour] blocks are not part of the pattern. */
export function isDateFormat(code: string): boolean {
  const pattern = code.replace(/"[^"]*"|\\.|\[[^\]]*\]|[_*]./g, '').toLowerCase();
  return /[dy]/.test(pattern) && !/general|standard/.test(pattern);
}

const TWO_DECIMAL_IDS = new Set([2, 4, 7, 8, 39, 40, 43, 44]);

/** How many decimals a number format shows, or null when it does not say (General, a percentage, 1E+05, no decimals). */
function shownDecimals(format: { id: number; code: string }): number | null {
  if (TWO_DECIMAL_IDS.has(format.id)) return 2;
  const pattern = format.code.split(';')[0].replace(/"[^"]*"|\\.|\[[^\]]*\]|[_*]./g, '');
  if (/[%eE]/.test(pattern)) return null;
  return /[0#?]\.(0+)(?![0#?])/.exec(pattern)?.[1].length ?? null;
}

/** Rounded half away from zero, as Excel shows it; `toFixed` would turn 1.005 into 1.00. */
function roundShown(value: number, decimals: number): number {
  const rounded = Number(`${Math.round(Number(`${Math.abs(value)}e${decimals}`))}e-${decimals}`);
  return Number.isFinite(rounded) ? Math.sign(value) * rounded : value;
}

/** A cell number as the file's reader needs it: an ISO day, a zero-padded code, or plain digits. */
export function numberText(raw: string, format: { id: number; code: string }, date1904: boolean): string {
  const value = Number(raw);
  if (!Number.isFinite(value)) return raw;
  if (DATE_FORMAT_IDS.has(format.id) || isDateFormat(format.code)) {
    // Day 60 is 29 February 1900, which Excel invented; every later day is one off.
    const days = date1904 ? value + 1462 : value < 60 ? value + 1 : value;
    const at = new Date(Date.UTC(1899, 11, 30) + Math.round(days * 86_400_000));
    if (Number.isNaN(at.getTime())) return raw;
    return at.toISOString().slice(0, 10);
  }
  // A postcode or a customer number formatted as 00000 is stored without its zeros.
  if (/^0{2,}$/.test(format.code) && Number.isInteger(value)) return String(value).padStart(format.code.length, '0');
  // Excel's own 15 digits: 0.1+0.2 is stored as 0.30000000000000004 and shown as 0.3.
  const exact = Number(value.toPrecision(15));
  // An amount computed as 45.225 and shown as 45.23 is the 45.23 its author sees.
  const decimals = shownDecimals(format);
  const rounded = decimals === null ? exact : roundShown(exact, decimals);
  if (Number.isInteger(rounded) && Math.abs(rounded) < 1e21) return BigInt(rounded).toString();
  // "45.225" would read as forty-five thousand; a fourth decimal cannot be a thousands group.
  return String(rounded).replace(/^(-?\d+\.\d{3})$/, '$10');
}

async function readWorkbook(bytes: Uint8Array<ArrayBuffer>, allSheets: boolean): Promise<ImportFile> {
  const part = openZip(bytes);
  const workbook = await part('xl/workbook.xml');
  const rels = await part('xl/_rels/workbook.xml.rels');
  if (!workbook || !rels) throw new ImportFileError('unreadable');
  const targets = new Map(all(rels, 'Relationship').map((r) => [r.getAttribute('Id') ?? '', r.getAttribute('Target') ?? '']));
  const pathOf = (target: string) => (target.startsWith('/') ? target.slice(1) : `xl/${target}`);

  const stringsPath = [...targets.values()].find((t) => /sharedStrings\.xml$/i.test(t));
  const stringsDoc = stringsPath ? await part(pathOf(stringsPath)) : null;
  const strings = stringsDoc ? all(stringsDoc, 'si').map(richText) : [];

  const stylesPath = [...targets.values()].find((t) => /styles\.xml$/i.test(t));
  const styles = stylesPath ? await part(pathOf(stylesPath)) : null;
  const codes = new Map(styles ? all(styles, 'numFmt').map((f) => [Number(f.getAttribute('numFmtId')), f.getAttribute('formatCode') ?? '']) : []);
  const cellXfs = styles ? all(styles, 'cellXfs')[0] : undefined;
  const formats = (cellXfs ? all(cellXfs, 'xf') : []).map((xf) => {
    const id = Number(xf.getAttribute('numFmtId') ?? 0);
    return { id, code: codes.get(id) ?? '' };
  });
  const flag = all(workbook, 'workbookPr')[0]?.getAttribute('date1904');
  const date1904 = flag === '1' || flag === 'true';

  const sheets = all(workbook, 'sheet').filter((s) => !/hidden/i.test(s.getAttribute('state') ?? ''));
  const read: { name: string; text: string }[] = [];
  for (const sheet of sheets) {
    const doc = await part(pathOf(targets.get(relId(sheet)) ?? ''));
    if (!doc) continue;
    const rows: string[][] = [];
    for (const row of all(doc, 'row')) {
      const cells: string[] = [];
      for (const c of all(row, 'c')) {
        const type = c.getAttribute('t');
        const raw = all(c, 'v')[0]?.textContent ?? '';
        let value = raw;
        if (type === 's') value = strings[Number(raw)] ?? '';
        else if (type === 'inlineStr') value = richText(c);
        else if (type === 'e') value = '';
        else if (type === 'b') value = raw === '1' ? 'true' : 'false';
        else if (type === 'd') value = raw.slice(0, 10);
        else if (type !== 'str' && raw) value = numberText(raw, formats[Number(c.getAttribute('s') ?? 0)] ?? { id: 0, code: '' }, date1904);
        const ref = c.getAttribute('r');
        const at = ref ? columnOf(ref) : cells.length;
        if (at >= MAX_COLUMNS) throw new ImportFileError('unreadable');
        while (cells.length < at) cells.push('');
        cells[at] = value.trim();
      }
      if (cells.some(Boolean)) rows.push(cells);
    }
    if (rows.length === 0) continue;
    // Excel leaves out empty cells at the end; the parser wants a full table.
    const width = rows.reduce((max, r) => Math.max(max, r.length), 0);
    const text = toCsv(rows.map((r) => [...r, ...Array<string>(width - r.length).fill('')]));
    read.push({ name: sheet.getAttribute('name') ?? '', text });
    if (!allSheets) break;
  }
  if (read.length === 0) throw new ImportFileError('empty');
  return {
    text: read[0].text,
    ...(sheets.length > 1 ? { sheet: read[0].name || undefined } : {}),
    ...(allSheets ? { sheets: read } : {}),
  };
}
