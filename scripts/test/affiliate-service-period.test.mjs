// Unit tests for the billing (service) month of an affiliate payment (#4864):
// src/lib/affiliateServicePeriod.ts — one spelling of a month cell for every door.
//
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatServicePeriod, parseServicePeriod, servicePeriodInFuture } from '../../src/lib/affiliateServicePeriod.ts';

const iso = (d) => (d ? d.toISOString() : null);

test('a month cell reads in every spelling a spreadsheet gives it, as the 1st at UTC midnight', () => {
  for (const raw of ['2027-03', '2027/3', '03.2027', '3/2027', '2027-03-17', '17.03.2027', ' 2027-03 ']) {
    assert.equal(iso(parseServicePeriod(raw)), '2027-03-01T00:00:00.000Z', raw);
  }
});

test('what is not a month is refused', () => {
  for (const raw of ['', 'März 2027', '2027-13', '2027-00', '13.2027', '31.02.2027', '2027-02-30', '1999-12', '27-03', '2027']) {
    assert.equal(parseServicePeriod(raw), null, raw);
  }
});

test('printed as YYYY-MM; a month not begun is in the future, the current one is not', () => {
  assert.equal(formatServicePeriod(new Date('2027-03-01T00:00:00Z')), '2027-03');
  const now = new Date('2027-03-31T23:00:00Z');
  assert.equal(servicePeriodInFuture(new Date('2027-03-01T00:00:00Z'), now), false);
  assert.equal(servicePeriodInFuture(new Date('2027-04-01T00:00:00Z'), now), true);
});
