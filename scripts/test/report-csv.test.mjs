// The CSV of a report or list export (#4274): src/lib/reports/render.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));
const { toCsv } = await import('../../src/lib/reports/render.ts');
const cells = (row, locale = 'en') => toCsv({ name: 's', columns: ['c'], rows: [row] }, locale).split('\n')[1];

test('text from a form cannot run as a formula', () => {
  assert.equal(cells(['=HYPERLINK("http://x.example")']), `"'=HYPERLINK(""http://x.example"")"`);
  assert.equal(cells(['@SUM(A1)', '+cmd|x', '-2+cmd|x']), `"'@SUM(A1)","'+cmd|x","'-2+cmd|x"`);
});

test('numbers, percentages and phone numbers stay as they are', () => {
  assert.equal(cells([-5, '-5%', '+49 (30) 123-45', 'Ayşe', '']), '"-5","-5%","+49 (30) 123-45","Ayşe",""');
});

test('a German or Turkish spreadsheet gets its own separator and decimal sign', () => {
  const row = [1234.5, -0.5, 7, '12.5%', '3.4.2026', 'v1.2', 'a;b', '2026-12-30'];
  for (const locale of ['de', 'tr']) {
    assert.equal(cells(row, locale), '"1234,5";"-0,5";"7";"12,5%";"3.4.2026";"v1.2";"a;b";"2026-12-30"');
  }
  assert.equal(cells(row), '"1234.5","-0.5","7","12.5%","3.4.2026","v1.2","a;b","2026-12-30"');
});
