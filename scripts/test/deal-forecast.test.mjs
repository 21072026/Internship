// Unit tests for the weighted sales forecast (#4162) — src/lib/dealForecast.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));
const { parseCloseDay, closeDayText, isProbability, forecastByMonth } = await import('../../src/lib/dealForecast.ts');

const NOW = new Date('2026-12-25T21:00:00Z');
const deal = (valueMinor, day, probability, currency = 'EUR') => ({
  valueMinor, currency, probability, expectedCloseOn: day ? parseCloseDay(day) : null,
});

test('a close day is a real calendar day, stored at UTC midnight', () => {
  assert.equal(parseCloseDay('2027-02-28').toISOString(), '2027-02-28T00:00:00.000Z');
  assert.equal(closeDayText(parseCloseDay('2027-02-28')), '2027-02-28');
  for (const bad of ['2027-02-30', '2027-13-01', '27-01-01', '0202-01-01', '2027-01-01T10:00', '', null, 5]) {
    assert.equal(parseCloseDay(bad), null, String(bad));
  }
});

test('a probability is a whole percent', () => {
  for (const ok of [0, 1, 100]) assert.ok(isProbability(ok));
  for (const bad of [-1, 101, 50.5, '50', null, NaN]) assert.ok(!isProbability(bad), String(bad));
});

test('today still counts for its month, yesterday is overdue', () => {
  const [eur] = forecastByMonth([deal(1000, '2026-12-25', 50), deal(2000, '2026-12-24', 50)], NOW);
  assert.deepEqual(eur.months, [{ month: '2026-12', deals: 1, totalMinor: 1000, weightedMinor: 500, unweighted: 0 }]);
  assert.deepEqual(eur.overdue, { deals: 1, totalMinor: 2000, weightedMinor: 1000, unweighted: 0 });
  assert.equal(eur.undated, null);
});

test('a missing date or probability is reported, never guessed', () => {
  const [eur] = forecastByMonth([deal(1000, null, 80), deal(3000, '2027-01-10', null), deal(5000, '2027-01-31', 0)], NOW);
  assert.deepEqual(eur.undated, { deals: 1, totalMinor: 1000, weightedMinor: 800, unweighted: 0 });
  assert.deepEqual(eur.months, [{ month: '2027-01', deals: 2, totalMinor: 8000, weightedMinor: 0, unweighted: 1 }]);
});

test('the weighted sum is rounded once, not per deal', () => {
  // Three times 0.5 of a cent: 1.5 → 2, where per-deal rounding would give 3.
  const [eur] = forecastByMonth([1, 2, 3].map(() => deal(1, '2027-03-01', 50)), NOW);
  assert.equal(eur.months[0].weightedMinor, 2);
});

test('currencies are kept apart and months are in order', () => {
  const out = forecastByMonth([deal(100, '2027-05-01', 100, 'USD'), deal(100, '2027-04-01', 100), deal(100, '2027-01-01', 100)], NOW);
  assert.deepEqual(out.map((c) => c.currency), ['EUR', 'USD']);
  assert.deepEqual(out[0].months.map((m) => m.month), ['2027-01', '2027-04']);
  assert.deepEqual(forecastByMonth([], NOW), []);
});

test('a close day is behind us from the next UTC day on (#4273)', async () => {
  const { isCloseDatePassed } = await import('../../src/lib/dealForecast.ts');
  const now = new Date('2026-12-29T23:30:00Z');
  assert.equal(isCloseDatePassed(new Date('2026-12-28T00:00:00Z'), now), true);
  assert.equal(isCloseDatePassed(new Date('2026-12-29T00:00:00Z'), now), false);
  assert.equal(isCloseDatePassed(null, now), false);
});
