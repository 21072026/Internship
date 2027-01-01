// Server-only PDF rendering for internship certificates & reference letters
// (#813). SEE docs/agent-experience.md for why this isn't the browser
// print/HTML pipeline the rest of the app uses (activityReport,
// TemplatesLibrary): those produce bytes only inside a user's browser tab,
// with nothing for the server to persist. A certificate must be stored as a
// Document row and be re-downloadable later through documentAccess — that
// needs real PDF bytes at generation time, not a print dialog.
//
// pdf-lib is pure JS/TS with zero native dependencies and never spawns a
// browser process, so it adds a few MB to node_modules and no Chromium/
// wkhtmltopdf binary to the Docker image, and carries none of headless
// Chromium's per-render memory footprint (OOM risk) — it draws primitives
// (text, lines, images) directly into a PDF byte stream in-process. The
// trade-off: it cannot lay out arbitrary HTML/CSS, so this module implements
// a small renderer for the same constrained markdown subset renderTemplate.ts
// already defines (#/##, **bold** headings only, "- " bullets, paragraphs).
// Inline bold within a paragraph/bullet is intentionally not supported — the
// on-screen preview (templateToHtml) still renders it correctly; only the
// final PDF strips ** markers rather than mixing fonts mid-line, which was
// judged not worth the added text-wrapping complexity for a short document.

import { PDFDocument, PDFFont, PDFPage, rgb, type RGB } from 'pdf-lib';
import { isHexColor, type ResolvedBranding } from './branding';
import { fetchPublicBytes } from './ssoFetch';
import { intlLocaleFor } from './intlLocale';
import { embedPdfFonts } from './pdfFonts';

export interface CertificatePdfInput {
  title: string;
  bodyMarkdown: string;
  branding: ResolvedBranding;
  signatureName: string;
  signatureTitle: string;
  generatedAt: Date;
  /** The language the text is written in; the date follows it. */
  locale?: string;
}

const PAGE_WIDTH = 841.89; // A4 landscape
const PAGE_HEIGHT = 595.28;
const MARGIN_X = 70;

export function hexToRgb(hex: string | null): RGB | null {
  if (!hex || !isHexColor(hex)) return null;
  let h = hex.trim().slice(1);
  if (h.length === 3) h = h.split('').map((ch) => ch + ch).join('');
  return rgb(parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255);
}

/** A logo larger than this is skipped, not buffered. */
const MAX_LOGO_BYTES = 5 * 1024 * 1024;

export async function tryEmbedImage(doc: PDFDocument, url: string) {
  try {
    let bytes: Uint8Array;
    if (url.startsWith('data:')) {
      const base64 = url.split(',')[1] ?? '';
      bytes = Buffer.from(base64, 'base64');
    } else if (/^https?:\/\//.test(url)) {
      // The logo URL is tenant-supplied (Organization.brandLogoUrl) but fetched
      // from the SERVER's network position, so it is the same hazard the webhook
      // sender guards against (#893): `http://169.254.169.254/…` reaches cloud
      // metadata and `http://127.0.0.1:3306` reaches the database, neither of
      // which the admin's own browser could touch. Nothing is echoed back here —
      // the bytes only ever become an embedded image — so an unguarded fetch is
      // a *blind* SSRF, still enough to probe internal services by timing and to
      // poke internal HTTP endpoints that act on a bare GET. Same allowlist as
      // the webhooks: https only, on a publicly-resolving address — asked again
      // for every redirect target, with a timeout and a byte cap.
      bytes = await fetchPublicBytes(url, MAX_LOGO_BYTES);
    } else {
      return null;
    }
    try {
      return await doc.embedPng(bytes);
    } catch {
      return await doc.embedJpg(bytes);
    }
  } catch {
    // Unreachable, blocked or unsupported logo — skip it rather than fail the
    // whole document. A certificate without the logo is still a valid
    // certificate; a 500 on download is not.
    return null;
  }
}

export function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && font.widthOfTextAtSize(candidate, size) > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

interface BodyLine { text: string; x: number; size: number; bold: boolean; advance: number }

/** The body as placed lines, so its height is known before anything is drawn. */
function layOutBody(markdown: string, fonts: { font: PDFFont; bold: PDFFont }, size: number, maxWidth: number): BodyLine[] {
  const lineHeight = size * 1.42;
  const out: BodyLine[] = [];
  const place = (text: string, x: number, lineSize: number, bold: boolean, advance: number) => out.push({ text, x, size: lineSize, bold, advance });
  for (const raw of markdown.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) {
      place('', 0, size, false, lineHeight * 0.5);
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      const headingSize = heading[1].length === 1 ? size + 3 : size + 1;
      for (const w of wrapText(heading[2].replace(/\*\*/g, ''), fonts.bold, headingSize, maxWidth)) place(w, 0, headingSize, true, lineHeight + 2);
      continue;
    }
    const bullet = /^-\s+(.*)$/.exec(line);
    if (bullet) {
      wrapText(bullet[1].replace(/\*\*/g, ''), fonts.font, size, maxWidth - 28).forEach((w, i) => place(i === 0 ? `•  ${w}` : w, i === 0 ? 14 : 24, size, false, lineHeight));
      continue;
    }
    for (const w of wrapText(line.replace(/\*\*/g, ''), fonts.font, size, maxWidth)) place(w, 0, size, false, lineHeight);
  }
  return out;
}

const heightOf = (lines: BodyLine[]) => lines.reduce((sum, l) => sum + l.advance, 0);

/** Where the signature line sits; the body ends above it. */
const SIGNATURE_Y = 100;
const BODY_FLOOR = SIGNATURE_Y + 34;
const BODY_SIZES = [12, 11, 10, 9];

export async function generateCertificatePdf(raw: CertificatePdfInput): Promise<Buffer> {
  const doc = await PDFDocument.create();
  // Every drawn string through safe(): a font throws on a character it lacks,
  // and a mentee's own name must never turn their certificate into a 500.
  const { font, bold, safe } = await embedPdfFonts(doc);
  const input: CertificatePdfInput = {
    ...raw,
    title: safe(raw.title),
    bodyMarkdown: safe(raw.bodyMarkdown),
    branding: { ...raw.branding, name: safe(raw.branding.name) },
    signatureName: safe(raw.signatureName),
    signatureTitle: safe(raw.signatureTitle),
  };
  const accent = hexToRgb(input.branding.color) ?? rgb(0.15, 0.23, 0.42);

  const framedPage = (): PDFPage => {
    const p = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    p.drawRectangle({
      x: 24, y: 24, width: PAGE_WIDTH - 48, height: PAGE_HEIGHT - 48,
      borderColor: accent, borderWidth: 3,
    });
    p.drawRectangle({
      x: 34, y: 34, width: PAGE_WIDTH - 68, height: PAGE_HEIGHT - 68,
      borderColor: accent, borderWidth: 0.75,
    });
    return p;
  };
  let page = framedPage();

  let y = PAGE_HEIGHT - 80;
  const maxWidth = PAGE_WIDTH - MARGIN_X * 2;

  if (input.branding.logoUrl) {
    const img = await tryEmbedImage(doc, input.branding.logoUrl);
    if (img) {
      // A tall logo is bounded by its height, so it cannot push the text off the page.
      const scale = Math.min(90 / img.width, 90 / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      page.drawImage(img, { x: (PAGE_WIDTH - w) / 2, y: y - h + 20, width: w, height: h });
      y -= h + 10;
    }
  }

  const orgNameSize = 12;
  page.drawText(input.branding.name, {
    x: (PAGE_WIDTH - font.widthOfTextAtSize(input.branding.name, orgNameSize)) / 2,
    y, size: orgNameSize, font, color: rgb(0.4, 0.4, 0.4),
  });
  y -= 34;

  const titleSize = 22;
  page.drawText(input.title, {
    x: (PAGE_WIDTH - bold.widthOfTextAtSize(input.title, titleSize)) / 2,
    y, size: titleSize, font: bold, color: accent,
  });
  y -= 44;

  // A long text is set smaller until it ends above the signature; one that is
  // too long even then goes on to a further page, and the signature to the last.
  const room = y - BODY_FLOOR;
  const layouts = BODY_SIZES.map((size) => layOutBody(input.bodyMarkdown, { font, bold }, size, maxWidth));
  const body = layouts.find((lines) => heightOf(lines) <= room) ?? layouts[BODY_SIZES.indexOf(10)];
  for (const line of body) {
    if (line.text && y < BODY_FLOOR) {
      page = framedPage();
      y = PAGE_HEIGHT - 80;
    }
    if (line.text) page.drawText(line.text, { x: MARGIN_X + line.x, y, size: line.size, font: line.bold ? bold : font });
    y -= line.advance;
  }

  const sigY = SIGNATURE_Y;
  page.drawLine({ start: { x: MARGIN_X, y: sigY }, end: { x: MARGIN_X + 220, y: sigY }, thickness: 1, color: rgb(0.3, 0.3, 0.3) });
  page.drawText(input.signatureName, { x: MARGIN_X, y: sigY - 16, size: 11, font: bold });
  if (input.signatureTitle) {
    page.drawText(input.signatureTitle, { x: MARGIN_X, y: sigY - 30, size: 10, font, color: rgb(0.4, 0.4, 0.4) });
  }

  const dateStr = new Intl.DateTimeFormat(intlLocaleFor(input.locale), { dateStyle: 'long', timeZone: 'UTC' }).format(input.generatedAt);
  page.drawText(dateStr, {
    x: PAGE_WIDTH - MARGIN_X - font.widthOfTextAtSize(dateStr, 10),
    y: sigY - 16, size: 10, font, color: rgb(0.4, 0.4, 0.4),
  });

  const bytes = await doc.save();
  return Buffer.from(bytes);
}
