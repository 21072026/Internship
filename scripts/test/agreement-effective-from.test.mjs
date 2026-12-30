// From when a new agreement version applies. No Next, no DB.
//
// Run: npm run test:unit  (node --test --experimental-strip-types)
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { agreementEffectiveFrom } = await import('../../src/lib/mentoringAgreementRule.ts');

const now = new Date('2026-12-30T15:00:00Z');
const thisMorning = new Date('2026-12-30T09:00:00Z');

test('no date means now', () => {
  assert.deepEqual(agreementEffectiveFrom(undefined, thisMorning, now), now);
});

test('today means now, so it outranks a version saved this morning', () => {
  assert.deepEqual(agreementEffectiveFrom(new Date('2026-12-30T00:00:00Z'), thisMorning, now), now);
});

test('a date before the version in force is refused', () => {
  assert.equal(agreementEffectiveFrom(new Date('2026-12-01T00:00:00Z'), thisMorning, now), null);
});

test('a past date after the version in force, and a future one, are kept', () => {
  const past = new Date('2026-12-20T00:00:00Z');
  const future = new Date('2027-01-15T00:00:00Z');
  assert.deepEqual(agreementEffectiveFrom(past, new Date(0), now), past);
  assert.deepEqual(agreementEffectiveFrom(future, thisMorning, now), future);
});
