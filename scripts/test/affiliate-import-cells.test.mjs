// Unit tests for what the affiliate imports read from a cell
// (src/lib/affiliateImportCells.ts): amounts, reference keys and a partner's
// special terms. SYNTHETIC values only.
//
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));
const { parseImportAmount, sameKey, readTermColumns } = await import('../../src/lib/affiliateImportCells.ts');

test('amounts: only unambiguous shapes are read; anything else is refused, never guessed', () => {
  const ok = {
    '1234': 123_400,
    '19,99': 1_999,
    '19.99': 1_999,
    '19,9': 1_990,
    '0': 0,
    '1.234,56': 123_456,
    '1,234.56': 123_456,
    '1 234,56': 123_456,
    "1'234.56": 123_456,
    '1.234': 123_400,
    '12.345.678,90': 1_234_567_890,
    '19,999': 1_999_900, // three digits after a mark are a thousands group, as in 1.234
  };
  for (const [raw, minor] of Object.entries(ok)) assert.equal(parseImportAmount(raw), minor, raw);
  for (const raw of ['100.0000', '1e3', '−5', '-5', '+5', '12abc', '1.234.56', '1,234,5', '1.23.456', '€19', '']) {
    assert.equal(parseImportAmount(raw), null, raw);
  }
});

test('keys compare like the database: case, accents and ß', () => {
  assert.equal(sameKey(' Müller '), sameKey('MULLER'));
  assert.equal(sameKey('Straße'), sameKey('strasse'));
  assert.equal(sameKey('pay-é'), sameKey('PAY-E'));
  assert.notEqual(sameKey('pay-1'), sameKey('pay-2'));
});

const COLUMNS = ['special_from', 'special_percent', 'special_switch_at_customer', 'special_window_months', 'special_until', 'after_counter'];
const read = (...values) => readTermColumns((name) => values[COLUMNS.indexOf(name)] ?? '');
const issuesOf = (r) => r.issues.map((i) => `${i.subject}:${i.code}`).sort();

test('no special columns, or empty ones: no periods', () => {
  assert.deepEqual(read(), { periods: [], issues: [] });
});

test('special terms until a day, then the programme terms from the next day', () => {
  const r = read('2025-01-01', '25', '1', '60', '2026-11-30', 'RESTART');
  assert.deepEqual(r.issues, []);
  assert.deepEqual(r.periods, [
    { effectiveFrom: '2025-01-01', kind: 'SPECIAL', percentBps: 2_500, switchAtCustomer: 1, windowMonths: 60, counter: 'CONTINUE' },
    { effectiveFrom: '2026-12-01', kind: 'STANDARD', percentBps: null, switchAtCustomer: null, windowMonths: null, counter: 'RESTART' },
  ]);
  // Open-ended, a decimal percent with a comma, empty values inherit.
  assert.deepEqual(read('2025-01-01', '12,5').periods, [
    { effectiveFrom: '2025-01-01', kind: 'SPECIAL', percentBps: 1_250, switchAtCustomer: null, windowMonths: null, counter: 'CONTINUE' },
  ]);
  // after_counter defaults to CONTINUE.
  assert.equal(read('2025-01-01', '25', '', '', '2026-11-30').periods[1].counter, 'CONTINUE');
  // RESUME (#4239): the programme count carries on without the special customers.
  assert.equal(read('2025-01-01', '25', '1', '60', '2026-11-30', 'resume').periods[1].counter, 'RESUME');
});

test('special terms the periods would refuse are issues, and give no period', () => {
  assert.deepEqual(issuesOf(read('', '25', '1', '60')), ['special_from:terms_without_from']);
  assert.deepEqual(issuesOf(read('2025-02-30', '25')), ['special_from:invalid_date']);
  assert.deepEqual(issuesOf(read('2025-01-01', '0')), ['special_percent:invalid_terms']);
  assert.deepEqual(issuesOf(read('2025-01-01', '25%', '1.5', 'x')), ['special_percent:invalid_terms', 'special_switch_at_customer:invalid_terms', 'special_window_months:invalid_terms']);
  assert.deepEqual(issuesOf(read('2025-01-01')), ['special_percent:invalid_terms']); // no value at all
  assert.deepEqual(issuesOf(read('2025-06-01', '25', '', '', '2025-05-31')), ['special_until:until_before_from']);
  assert.deepEqual(issuesOf(read('2025-01-01', '25', '', '', '', 'RESTART')), ['after_counter:invalid_terms']);
  assert.deepEqual(issuesOf(read('2025-01-01', '25', '', '', '2026-01-01', 'LATER')), ['after_counter:invalid_terms']);
  assert.deepEqual(read('2025-01-01', '0').periods, []);
});
