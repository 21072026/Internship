// Files in a chat message (#2775): what may be sent, and the request that sends
// them. Dependency-free so `npm test` pins it; the pickers and the viewer are
// attachmentDevice.ts.

/** What POST /api/messages takes — a copy of src/lib/documentFileRule.ts, compared with it by the test. */
export const SENDABLE_TYPES: Record<string, readonly string[]> = {
  'application/pdf': ['pdf'],
  'application/msword': ['doc'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['docx'],
  'image/png': ['png'],
  'image/jpeg': ['jpg', 'jpeg'],
};
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
/** The route keeps the first ten files and drops the rest without a word. */
export const MAX_FILES = 10;

export interface PickedFile {
  /** Where the phone put it; also what tells two files apart. */
  uri: string;
  name: string;
  type: string;
  size: number;
}

export type Refusal = 'type' | 'size' | 'count';

/** A picker does not always know the type; the name then says it. */
export function fileType(name: string, reported?: string | null): string {
  const type = (reported ?? '').toLowerCase().split(';')[0].trim();
  if (type === 'image/jpg') return 'image/jpeg';
  if (type && type !== 'application/octet-stream') return type;
  const ext = name.toLowerCase().split('.').pop() ?? '';
  return Object.keys(SENDABLE_TYPES).find((t) => SENDABLE_TYPES[t].includes(ext)) ?? type;
}

/** Add what was picked to what is already attached; files that cannot be sent are left out and the first reason is said. */
export function addFiles(current: readonly PickedFile[], picked: readonly PickedFile[]): { files: PickedFile[]; refused: Refusal | null } {
  const files = [...current];
  let refused: Refusal | null = null;
  for (const f of picked) {
    if (files.some((x) => x.uri === f.uri)) continue;
    const reason: Refusal | null = !(f.type in SENDABLE_TYPES) ? 'type' : f.size > MAX_FILE_BYTES ? 'size' : files.length >= MAX_FILES ? 'count' : null;
    if (reason) refused ??= reason;
    else files.push(f);
  }
  return { files, refused };
}

/** A name that can be a file on the phone: no folders, no control characters, its ending kept. */
export function safeFileName(name: string): string {
  const clean = name.replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, '_').replace(/^\.+/, '').trim();
  if (clean.length <= 100) return clean || 'file';
  const dot = clean.lastIndexOf('.');
  const ext = dot > 0 && clean.length - dot <= 10 ? clean.slice(dot) : '';
  return clean.slice(0, 100 - ext.length) + ext;
}

/** The name a download carries: `filename*` (the real one) before the ASCII `filename`, else the last part of its address. */
export function downloadName(disposition: string | null, path: string): string {
  const extended = /filename\*\s*=\s*utf-8''([^;]+)/i.exec(disposition ?? '')?.[1];
  if (extended) {
    try {
      return decodeURIComponent(extended.trim());
    } catch {
      // A broken escape: the plain name is still there.
    }
  }
  const plain = /filename\s*=\s*(?:"([^"]*)"|([^;]+))/i.exec(disposition ?? '');
  return (plain?.[1] ?? plain?.[2])?.trim() || path.split('?')[0].split('/').filter(Boolean).pop() || 'file';
}

/**
 * The multipart body, written by hand: Expo's own FormData percent-encodes the
 * file name, and the server would store "%C3%96zge%20CV.pdf".
 */
export function multipart(
  fields: Record<string, string>,
  files: readonly { name: string; type: string; bytes: Uint8Array }[],
  boundary = `----InternCRMApp${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`,
): { body: Uint8Array<ArrayBuffer>; contentType: string } {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const text = (s: string) => parts.push(enc.encode(s));
  for (const [name, value] of Object.entries(fields)) {
    text(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`);
  }
  for (const f of files) {
    const filename = f.name.replace(/[\r\n]/g, ' ').replace(/"/g, '%22');
    text(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${f.type}\r\n\r\n`);
    parts.push(f.bytes);
    text('\r\n');
  }
  text(`--${boundary}--\r\n`);
  const body = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    body.set(p, at);
    at += p.length;
  }
  return { body, contentType: `multipart/form-data; boundary=${boundary}` };
}
