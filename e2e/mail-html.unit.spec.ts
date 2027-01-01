// The document and the plain-text part every mail is sent with (src/lib/mailHtml.ts).
import { mailReportTable } from '../src/lib/mailTable';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';
import { htmlToText, mailDocument } from '@/lib/mailHtml';
import { ctaBlock } from '@/services/emailService';

test.describe('mailDocument', () => {
  test('wraps a fragment in a document with a language, a charset and a viewport', () => {
    const html = mailDocument('<div><p>Hallo</p></div>', { subject: 'A & B "<c>"', locale: 'de' });
    expect(html).toMatch(/^<!DOCTYPE html>\n<html lang="de">/);
    expect(html).toContain('<meta charset="utf-8">');
    expect(html).toContain('name="viewport"');
    expect(html).toContain('<title>A &amp; B &quot;&lt;c&gt;&quot;</title>');
    expect(html).toContain('<div><p>Hallo</p></div>');
  });

  test('lets a long link wrap, so a phone does not shrink the mail to fit it', () => {
    expect(mailDocument('<div>x</div>', { subject: 's' })).toMatch(/<body style="[^"]*overflow-wrap:break-word/);
  });

  test('claims no language it was not told', () => {
    expect(mailDocument('<div>x</div>', { subject: 's' })).toContain('<html><head>');
  });

  test('leaves a body that is already a document alone', () => {
    const doc = '<!DOCTYPE html>\n<html lang="tr"><body>x</body></html>';
    expect(mailDocument(doc, { subject: 's', locale: 'en' })).toBe(doc);
  });
});

test.describe('htmlToText', () => {
  test('keeps the address of a link broken across lines', () => {
    expect(htmlToText('<a href="https://x.example/a" style="\n color:red;\n">\n   Open\n   it\n</a>')).toBe('Open it (https://x.example/a)');
  });

  test('keeps the address of the shared button', () => {
    expect(htmlToText(ctaBlock({ accent: '#123456' }, 'https://x.example/go?a=1&amp;b=2', 'Go'))).toBe('Go (https://x.example/go?a=1&b=2)');
  });

  test('does not print a bare address twice', () => {
    expect(htmlToText('<a href="https://x.example">https://x.example</a>')).toBe('https://x.example');
  });

  test('decodes what esc() encoded, once', () => {
    expect(htmlToText('<p>&quot;R&amp;D&quot; &lt;b&gt; it&#39;s &amp;lt; &#x2192; &unknown;</p>')).toBe('"R&D" <b> it\'s &lt; → &unknown;');
  });

  test('separates table cells, marks list items and drops the head', () => {
    expect(htmlToText('<html><head><title>T</title></head><body><table><tr><td>A</td><td>1</td></tr></table><ul><li>x</li><li>y</li></ul></body></html>')).toBe('A 1\n- x\n- y');
  });

  test('drops comments, styles and scripts, also when they are left open', () => {
    expect(htmlToText('a<!-- x --><style>p{}</style><SCRIPT>y()</script >b')).toBe('a b');
    expect(htmlToText('a<!-- x')).toBe('a');
    expect(htmlToText('a<style>p{}')).toBe('a');
  });

  test('keeps a bare less-than sign', () => {
    expect(htmlToText('<p>3 < 5 and 7 > 6</p>')).toBe('3 < 5 and 7 > 6');
  });

  test('stays fast on a body full of openings', () => {
    const started = Date.now();
    for (const piece of ['<!--', '<a href="x">', '<style>', '<head', '<a ', '<', '</a>']) htmlToText(piece.repeat(200_000));
    expect(Date.now() - started).toBeLessThan(1_500);
  });

  test('keeps the line breaks somebody typed', () => {
    expect(htmlToText('<div style="white-space:pre-wrap">one\n\ntwo\nthree</div>')).toBe('one\n\ntwo\nthree');
  });
});

test('the shared button is one line and carries the Outlook padding on its cell', () => {
  const html = ctaBlock({ accent: '#123456' }, 'https://x.example', 'Go');
  expect(html).not.toContain('\n');
  expect(html).toContain('bgcolor="#123456"');
  expect(html).toContain('mso-padding-alt:12px 24px');
});

test('no mail draws a button Outlook would show without its padding', () => {
  const files = ['src/services', 'src/lib'].flatMap((dir) =>
    readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.ts'))
      .map((f) => join(dir, f)),
  );
  const bare = files.flatMap((file) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => /<a [^>]*display:\s*inline-block/.test(line) && !line.includes('mso-padding-alt'))
      .map((line) => `${file}: ${line.trim().slice(0, 80)}`),
  );
  expect(bare, 'use ctaBlock() from emailService').toEqual([]);
});

// formatInTimeZone() already ends in the zone: a guest read "05:54 (GMT+3) (GMT+3)".
test('no mail writes the time zone twice', () => {
  const dir = join(process.cwd(), 'src/services/email');
  const twice = readdirSync(dir).filter((f) => /formatInTimeZone\([^`\n]*\)\} \(\$\{zoneLabel/.test(readFileSync(join(dir, f), 'utf8')));
  expect(twice).toEqual([]);
});

test('a report with more columns than a phone holds becomes one named block per row', () => {
  const cols = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `C${i}` }));
  expect(mailReportTable(cols(3), [['a', 1, 2]])).toContain('<table');
  const wide = mailReportTable(cols(5), [['<b>x</b>', 1, 2, 3, 4]]);
  expect(wide).not.toContain('<table');
  expect(wide).not.toContain('<b>x</b>');
  expect(wide).toContain('C0: <strong>&lt;b&gt;x&lt;/b&gt;</strong>');
  for (const pair of ['C1: <strong>1</strong> ·', 'C2: <strong>2</strong> ·', 'C3: <strong>3</strong> ·', 'C4: <strong>4</strong></span>']) expect(wide).toContain(pair);
});
