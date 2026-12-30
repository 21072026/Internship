export const DOCUMENT_TYPES = ['CV', 'CONTRACT', 'CERTIFICATE', 'OTHER'] as const;

// Which files a message or a document may be (client-safe: the composer asks
// before an upload, the routes ask again).
export const ALLOWED_DOC_MIME = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/png',
  'image/jpeg',
]);

export const MAX_DOC_BYTES = 10 * 1024 * 1024; // 10 MB

/** The refusal the route would answer, in its own shape, or null. */
export function docFileRefusal(file: { type: string; size: number }): { code: 'file_type' } | { code: 'file_too_large'; maxMb: number } | null {
  if (!ALLOWED_DOC_MIME.has(file.type)) return { code: 'file_type' };
  if (file.size > MAX_DOC_BYTES) return { code: 'file_too_large', maxMb: MAX_DOC_BYTES / (1024 * 1024) };
  return null;
}
