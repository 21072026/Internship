// The two shapes one mail body is sent in: the HTML document and its text/plain
// twin. Pure and dependency-free; pinned by e2e/mail-html.unit.spec.ts.

function escapeAttr(s: string): string {
  return s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c] as string);
}

/**
 * The document around a template's fragment. The builders return a bare `<div>`,
 * and a mail client left to guess renders it at desktop width on a phone (no
 * viewport), in a legacy box model (no doctype), and reads it aloud with the
 * wrong voice (no language). A body that is already a document — the newsletter —
 * is returned as it is.
 *
 * No `color-scheme` on purpose: the templates set no background, so a client's
 * own dark mode keeps doing what it does today.
 */
export function mailDocument(body: string, opts: { subject: string; locale?: string | null }): string {
  if (/<html[\s>]/i.test(body)) return body;
  const lang = opts.locale ? ` lang="${escapeAttr(opts.locale)}"` : '';
  return `<!DOCTYPE html>
<html${lang}><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<title>${escapeAttr(opts.subject)}</title>
</head>
<body style="margin:0;padding:16px;">
${body}
</body></html>`;
}

const ENTITIES: Record<string, string> = {
  nbsp: ' ',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  middot: '·',
  bull: '•',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  rarr: '→',
  larr: '←',
  copy: '©',
  amp: '&',
};

/** One pass, so `&amp;lt;` becomes the `&lt;` somebody typed and not a `<`. */
function decodeEntities(s: string): string {
  return s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/gi, (whole, dec, hex, name) => {
    if (name) return ENTITIES[String(name).toLowerCase()] ?? whole;
    const code = dec ? Number.parseInt(dec, 10) : Number.parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/**
 * Spam filters score HTML-only mail down, and some readers show nothing else, so
 * every mail carries this text part. Line breaks in the source are kept (message
 * bodies are sent `white-space: pre-wrap`); the templates' own indentation is not.
 */
export function htmlToText(html: string): string {
  const text = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, ' ')
    // The label may be on its own line inside a multi-line <a>: the address must
    // survive that, or a text reader gets a button they cannot press.
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, inner: string) => {
      const label = inner.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      return !label || label === href ? href : `${label} (${href})`;
    })
    .replace(/<li\b[^>]*>/gi, '- ')
    .replace(/<\/(td|th)>/gi, ' ')
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return decodeEntities(text)
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]{2,}/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
