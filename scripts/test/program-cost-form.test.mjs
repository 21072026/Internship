import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./ts-extensionless-resolve.mjs', import.meta.url);
const { parseCostAmount, amountText, monthOf } = await import('../../src/lib/programCostForm.ts');

test('a typed amount becomes minor units in every way people write it', () => {
  assert.equal(parseCostAmount('1.234,50', 'EUR'), 123450);
  assert.equal(parseCostAmount('1,234.50', 'EUR'), 123450);
  assert.equal(parseCostAmount('1200', 'EUR'), 120000);
  assert.equal(parseCostAmount('-80', 'EUR'), -8000);
  assert.equal(parseCostAmount('5000', 'JPY'), 5000);
});

test('what is not an amount is refused', () => {
  for (const raw of ['', '  ', '0', 'abc', '12 months', '99999999999']) assert.equal(parseCostAmount(raw, 'EUR'), null, raw);
});

test('a stored amount survives being opened and saved again', () => {
  for (const locale of ['en', 'tr', 'de']) {
    for (const [minor, code] of [[123450, 'EUR'], [-8001, 'CHF'], [1_000_000_00, 'TRY'], [5000, 'JPY']]) {
      assert.equal(parseCostAmount(amountText(minor, code, locale), code), minor, `${minor} ${code} ${locale}`);
    }
  }
});

test('the month of a day', () => {
  assert.deepEqual(monthOf('2028-02-10'), { start: '2028-02-01', end: '2028-02-29' });
  assert.deepEqual(monthOf('2026-12-29'), { start: '2026-12-01', end: '2026-12-31' });
});
