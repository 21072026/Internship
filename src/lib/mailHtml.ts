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
 * Long links wrap: one sign-in link wider than the phone makes the phone shrink the
 * whole mail to fit. Not `anywhere`, which would let a table's columns break words.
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
<body style="margin:0;padding:16px;word-wrap:break-word;overflow-wrap:break-word;">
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

/** What a tag leaves behind in the text: everything not listed leaves nothing. */
function breakFor(name: string, closing: boolean): string {
  if (name === 'br') return '\n';
  if (!closing) return name === 'li' ? '- ' : '';
  if (name === 'td' || name === 'th') return ' ';
  return /^(?:p|div|h[1-6]|li|tr)$/.test(name) ? '\n' : '';
}

/**
 * Spam filters score HTML-only mail down, and some readers show nothing else, so
 * every mail carries this text part. Line breaks in the source are kept (message
 * bodies are sent `white-space: pre-wrap`); the templates' own indentation is not.
 *
 * One pass from left to right, not a chain of replaces: a mail body carries what
 * people typed, and a pattern that looks for a closing tag from every opening one
 * takes quadratic time on a body full of openings.
 */
export function htmlToText(html: string): string {
  let out = '';
  // The open link: its label may span lines and tags, and its address must
  // survive that, or a text reader gets a button they cannot press.
  let link: { href: string; from: number } | null = null;
  const closeLink = () => {
    if (!link) return;
    const label = out.slice(link.from).replace(/\s+/g, ' ').trim();
    out = out.slice(0, link.from) + (!label || label === link.href ? link.href : `${label} (${link.href})`);
    link = null;
  };

  let pos = 0;
  while (pos < html.length) {
    const lt = html.indexOf('<', pos);
    if (lt < 0) break;
    out += html.slice(pos, lt);
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      // Left open, a comment (like a style or a script below) runs to the end.
      pos = end < 0 ? html.length : end + 3;
      continue;
    }
    if (!/[a-z/!]/i.test(html.charAt(lt + 1))) {
      out += '<';
      pos = lt + 1;
      continue;
    }
    const gt = html.indexOf('>', lt);
    // No `>` left at all: nothing from here on is a tag, so do not ask again.
    if (gt < 0) {
      pos = lt;
      break;
    }
    const tag = html.slice(lt + 1, gt);
    pos = gt + 1;
    const closing = tag.startsWith('/');
    const name = (/^\/?([a-z][a-z0-9]*)/i.exec(tag)?.[1] ?? '').toLowerCase();
    if (!closing && (name === 'style' || name === 'script' || name === 'head')) {
      const closer = new RegExp(`</${name}[^<>]*>`, 'gi');
      closer.lastIndex = pos;
      pos = closer.exec(html) ? closer.lastIndex : html.length;
      out += ' ';
    } else if (name === 'a') {
      closeLink();
      const href = closing ? null : /\shref=(?:"([^"]+)"|'([^']+)')/i.exec(tag);
      if (href) link = { href: href[1] ?? href[2], from: out.length };
    } else {
      out += breakFor(name, closing);
    }
  }
  out += html.slice(pos);
  closeLink();

  return decodeEntities(out)
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]{2,}/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
