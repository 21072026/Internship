// Unit tests for the partner's CSV files (src/lib/affiliateExportRule.ts).
// Synthetic values only. Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportCsv, exportMoney, isExportDataset } from '../../src/lib/affiliateExportRule.ts';

test('amounts keep two decimals and follow the locale', () => {
  assert.equal(exportMoney(123456, 'en'), '1234.56');
  assert.equal(exportMoney(123456, 'de'), '1234,56');
  assert.equal(exportMoney(5, 'tr'), '0,05');
  assert.equal(exportMoney(-250, 'de'), '-2,50');
});

test('the separator follows the locale, with a BOM and CRLF', () => {
  assert.equal(exportCsv(['A', 'B'], [['x', { minor: 100 }]], 'de'), '\uFEFF"A";"B"\r\n"x";"1,00"');
  assert.equal(exportCsv(['A', 'B'], [['x', { minor: 100 }]], 'en'), '\uFEFF"A","B"\r\n"x","1.00"');
});

test('text cannot become a formula; amounts and quotes stay intact', () => {
  const csv = exportCsv(['A', 'B', 'C', 'D'], [['=1+1', 'say "hi"', { minor: -100 }, null]], 'en');
  assert.equal(csv.split('\r\n')[1], `"'=1+1","say ""hi""","-1.00",""`);
});

test('only the known datasets are served', () => {
  assert.equal(isExportDataset('commissions'), true);
  assert.equal(isExportDataset('payouts'), true);
  assert.equal(isExportDataset('customers'), false);
});
