// Unit tests for the directly-paid customer rule (#4863, src/lib/affiliateManualTierRule.ts).
//
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));
const { isDirectlyPaid, manualTierRequired, manualTierReadyAt } = await import('../../src/lib/affiliateManualTierRule.ts');

const day = (s) => new Date(`${s}T00:00:00Z`);

test('no free period + a start after the 1st = the base is entered by hand', () => {
  // The source names the free period's last day before (or on) the registration day.
  assert.equal(manualTierRequired({ registeredAt: day('2027-01-15'), freeUntil: day('2027-01-14') }, 2), true);
  assert.equal(manualTierRequired({ registeredAt: day('2027-01-15'), freeUntil: day('2027-01-15') }, 2), true);
  // A programme without a free period and no day named.
  assert.equal(manualTierRequired({ registeredAt: day('2027-01-25'), freeUntil: null }, 0), true);
});

test('a free period, or a start on the 1st, needs nothing by hand', () => {
  // 31 or 60 free days: the partial-month rule judges the first paid month.
  assert.equal(manualTierRequired({ registeredAt: day('2027-01-15'), freeUntil: day('2027-02-14') }, 2), false);
  assert.equal(manualTierRequired({ registeredAt: day('2027-01-15'), freeUntil: null }, 2), false);
  // Directly paid from the 1st: the first invoice is a whole month.
  assert.equal(isDirectlyPaid({ registeredAt: day('2027-01-01'), freeUntil: day('2026-12-31') }, 2), true);
  assert.equal(manualTierRequired({ registeredAt: day('2027-01-01'), freeUntil: day('2026-12-31') }, 2), false);
});

test('the base is final once the first 30 days are over', () => {
  assert.equal(manualTierReadyAt(day('2027-01-15')).toISOString(), '2027-02-14T00:00:00.000Z');
  assert.equal(manualTierReadyAt(new Date('2027-01-15T17:30:00Z')).toISOString(), '2027-02-14T00:00:00.000Z');
});
