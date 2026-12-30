import { test, expect } from '@playwright/test';
import { csvCell } from '../src/lib/csvCell';
import { httpUrl } from '../src/lib/httpUrl';
import { toCsv } from '../src/lib/reports/render';

// Two rules for text a person typed: it does not become a spreadsheet formula
// on the way out, and a link they gave is a web link.

test('a CSV cell never starts a formula', { tag: '@smoke' }, () => {
  expect(csvCell('=HYPERLINK("https://a.example","x")')).toBe(`"'=HYPERLINK(""https://a.example"",""x"")"`);
  for (const text of ['=1+1', '+cmd', '-cmd', '@SUM(A1)', '\t=1', '\r=1', '+1+cmd|x!A1']) expect(csvCell(text), text).toBe(`"'${text}"`);
});

test('numbers, phone numbers and ordinary text are left as they are', { tag: '@smoke' }, () => {
  for (const v of ['+49 (0)30 123-456', '-12.50', '-3,2 %', 'a=b', '', 'Ayşe']) expect(csvCell(v), v).toBe(`"${v}"`);
  expect(csvCell(-5)).toBe('"-5"');
  expect(csvCell(null)).toBe('""');
  expect(csvCell('say "hi"')).toBe('"say ""hi"""');
  expect(csvCell(new Date('2026-01-02T03:04:05Z'))).toBe('"2026-01-02T03:04:05.000Z"');
});

test('the shared report export uses it', { tag: '@smoke' }, () => {
  expect(toCsv({ name: 's', columns: ['Name'], rows: [['=1+1'], [-2]] }, 'en')).toBe('\uFEFF"Name"\n"\'=1+1"\n"-2"');
});

test('a stored link is http or https', { tag: '@smoke' }, () => {
  const ok = (v: string) => httpUrl().safeParse(v).success;
  for (const v of ['https://github.com/a/b', 'http://a.example/x?y=1']) expect(ok(v), v).toBe(true);
  for (const v of ['javascript:alert(1)', 'JavaScript://a.example/%0aalert(1)', 'data:text/html,x', 'vbscript:x', 'file:///etc/hosts', 'nope']) expect(ok(v), v).toBe(false);
});
