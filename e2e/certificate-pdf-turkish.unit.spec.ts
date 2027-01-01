import { test, expect } from '@playwright/test';
import { PDFParse } from 'pdf-parse';
import { generateCertificatePdf } from '../src/lib/certificatePdf';
import { generateOfferLetterPdf } from '../src/lib/offerLetterPdf';
import { buildCertificateBody, buildReferenceLetterBody, hasAuthorNote } from '../src/lib/certificateTemplates';
import type { ResolvedBranding } from '../src/lib/branding';

// The standard PDF fonts have no ş/ğ/ı/İ: first a Turkish name was a 500, then it was
// printed as "Sule Yildiz". Documents now embed their own font (src/lib/pdfFonts.ts).
const branding = { name: 'Örnek İş Programı', color: null, logoUrl: null } as unknown as ResolvedBranding;
const VARS = { menteeName: 'Şule Yıldız', mentorName: 'Şükrü Işık', companyName: 'Çağ A.Ş.', startDate: '2026-07-01', endDate: '2026-12-31', duration: '5 ay' };

async function read(pdf: Buffer) {
  const parser = new PDFParse({ data: new Uint8Array(pdf) });
  const { text, total } = await parser.getText();
  await parser.destroy();
  return { text: text.replace(/\s+/g, ' '), pages: total };
}

const certificate = (bodyMarkdown: string, locale = 'tr') =>
  generateCertificatePdf({ title: 'Staj Tamamlama Belgesi', bodyMarkdown, branding, signatureName: 'Şükrü Işık', signatureTitle: 'Mentör — Ğ', generatedAt: new Date('2026-10-29T00:00:00Z'), locale });

test('a certificate spells a Turkish name as it is written', { tag: '@smoke' }, async () => {
  const { text } = await read(await certificate('# Başarı\n\n**Ayşe Yağmur İnce** stajını başarıyla tamamladı.\n- Görev: Yazılım geliştirme'));
  for (const said of ['Örnek İş Programı', 'Ayşe Yağmur İnce stajını başarıyla tamamladı.', 'Yazılım geliştirme', 'Şükrü Işık', 'Mentör — Ğ', '29 Ekim 2026']) expect(text).toContain(said);
});

test('forty skills leave the certificate on one page, above its signature', async () => {
  const skills = Array.from({ length: 40 }, (_, i) => `Yetkinlik ${i + 1}`);
  const { text, pages } = await read(await certificate(buildCertificateBody({ ...VARS, skills }, 'tr')));
  expect(pages).toBe(1);
  expect(text).toContain('Yetkinlik 40');
  expect(text).toContain('Mentör — Ğ');
});

test('a reference letter longer than a page goes on, and is signed at its end', async () => {
  const sentence = 'Sie hat selbstständig gearbeitet und die Ergebnisse vorgestellt. ';
  const body = `${sentence.repeat(60).trim()}\n\nLetzter Satz.`;
  const { text, pages } = await read(await certificate(body, 'de'));
  expect(text.match(/selbstständig/g)).toHaveLength(60);
  expect(text.indexOf('Letzter Satz.')).toBeGreaterThan(0);
  expect(text.indexOf('Mentör — Ğ')).toBeGreaterThan(text.indexOf('Letzter Satz.'));
  expect(text).toContain('29. Oktober 2026');
  expect(pages).toBeLessThanOrEqual(2);
});

test('an offer letter keeps its letters, and a sign the font lacks is never a question mark for money', async () => {
  const { text } = await read(await generateOfferLetterPdf({ bodyMarkdown: 'Sayın **Şule Yıldız**,\n\n- Ücret: 45.000 ₺\n- 2.500 €', branding, footer: 'Tıklayarak kabul kaydı' }));
  for (const said of ['Sayın Şule Yıldız,', '45.000 TL', '2.500 €', 'Tıklayarak kabul kaydı']) expect(text).toContain(said);
});

test('the draft of a reference letter is recognised until its last gap is filled', () => {
  for (const locale of ['en', 'tr', 'de'] as const) {
    const draft = buildReferenceLetterBody({ ...VARS, skills: [] }, locale);
    expect(hasAuthorNote(draft)).toBe(true);
    const oneLeft = draft.replace(/\[[^\]]+\]/, 'x').replace(/\[[^\]]+\]/, 'x').replace(/\[[^\]]+\]/, 'x');
    expect(hasAuthorNote(oneLeft)).toBe(true);
    expect(hasAuthorNote(oneLeft.replace(/\[[^\]]+\]/, 'x'))).toBe(false);
  }
});
