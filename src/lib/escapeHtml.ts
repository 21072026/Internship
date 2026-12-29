// The escapes for text placed into HTML and XML that we build by hand (mails,
// feeds, metadata). One module, so a new sender does not write its own.
// Client-safe, no imports.

const HTML: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

/** For text and double-quoted attributes. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (c) => HTML[c]);
}

/** `escapeHtml` plus the apostrophe, for markup that may use single-quoted attributes. */
export function escapeHtmlStrict(value: string): string {
  return escapeHtml(value).replace(/'/g, '&#39;');
}

/** The five XML entities. */
export function escapeXml(value: string): string {
  return escapeHtml(value).replace(/'/g, '&apos;');
}
