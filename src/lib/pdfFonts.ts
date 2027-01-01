// The letters a generated PDF is set in. The PDF standard fonts cannot draw
// ş ğ ı İ, and a certificate that misspells the name it certifies is worthless,
// so the two weights we need are embedded from public/fonts (Liberation Sans,
// SIL OFL 1.1, the same widths as Helvetica). Where the files cannot be read the
// standard fonts and the WinAnsi fold still give a document instead of a 500.
// Server-only.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import { StandardFonts, type PDFDocument, type PDFFont } from 'pdf-lib';
import { logger } from '@/lib/logger';
import { foldTo, pdfSafeText } from './pdfText';

export interface PdfFonts {
  font: PDFFont;
  bold: PDFFont;
  /** The text with what these fonts cannot draw reduced to its base letter, or "?". */
  safe: (text: string) => string;
}

const fontFile = (weight: string) => readFile(path.join(process.cwd(), 'public', 'fonts', `LiberationSans-${weight}.ttf`));

export async function embedPdfFonts(doc: PDFDocument): Promise<PdfFonts> {
  try {
    const [regular, heavy] = await Promise.all([fontFile('Regular'), fontFile('Bold')]);
    doc.registerFontkit(fontkit);
    const font = await doc.embedFont(regular, { subset: true });
    const bold = await doc.embedFont(heavy, { subset: true });
    const inBoth = new Set(bold.getCharacterSet());
    const drawable = new Set(font.getCharacterSet().filter((code) => inBoth.has(code)));
    return { font, bold, safe: (text) => foldTo(text, (ch) => ch === '\n' || ch === '\r' || ch === '\t' || drawable.has(ch.codePointAt(0)!)) };
  } catch (e) {
    logger.warning('pdf.fonts_unavailable', { error: e instanceof Error ? e.message : String(e) });
    return { font: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold), safe: pdfSafeText };
  }
}
