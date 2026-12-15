// Unit tests for the partner term periods' write-time gate
// (src/lib/affiliatePartnerTermsRule.ts, #4075). SYNTHETIC values only.
//
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTermPeriod, checkNewPeriod, canRemovePeriod, MAX_TERM_PERIODS } from '../../src/lib/affiliatePartnerTermsRule.ts';

const FROM = new Date('2026-12-01T00:00:00Z');
const fields = (r) => (r.ok ? [] : r.issues.map((i) => `${i.field}:${i.code}`).sort());

test('a special period parses; empty values inherit the plan', () => {
  const r = parseTermPeriod({ kind: 'SPECIAL', percentBps: 2_500, switchAtCustomer: 1, windowMonths: null, counter: 'CONTINUE' }, FROM);
  assert.equal(r.ok, true);
  assert.deepEqual(r.period, { effectiveFrom: FROM, kind: 'SPECIAL', percentBps: 2_500, switchAtCustomer: 1, windowMonths: null, counter: 'CONTINUE' });
});

test('a standard period carries no values; a special one carries at least one', () => {
  assert.equal(parseTermPeriod({ kind: 'STANDARD', counter: 'RESTART' }, FROM).ok, true);
  assert.deepEqual(fields(parseTermPeriod({ kind: 'STANDARD', percentBps: 100, counter: 'RESTART' }, FROM)), ['percentBps:combination']);
  assert.deepEqual(fields(parseTermPeriod({ kind: 'SPECIAL', counter: 'CONTINUE' }, FROM)), ['kind:combination']);
});

test('bounds, types and required fields are refused, not clamped', () => {
  assert.deepEqual(fields(parseTermPeriod({ kind: 'SPECIAL', percentBps: 0, switchAtCustomer: 1.5, windowMonths: 601, counter: 'CONTINUE' }, FROM)), [
    'percentBps:range',
    'switchAtCustomer:type',
    'windowMonths:range',
  ]);
  assert.deepEqual(fields(parseTermPeriod({}, null)), ['counter:required', 'effectiveFrom:required', 'kind:required']);
  assert.deepEqual(fields(parseTermPeriod({ kind: 'OTHER', counter: 'x' }, FROM)), ['counter:type', 'kind:type']);
});

test('a new period starts after the latest payment, never on a taken date', () => {
  const period = { effectiveFrom: FROM, kind: 'STANDARD', percentBps: null, switchAtCustomer: null, windowMonths: null, counter: 'CONTINUE' };
  assert.deepEqual(checkNewPeriod({ period, existing: [], latestPaymentAt: null }), []);
  assert.deepEqual(checkNewPeriod({ period, existing: [], latestPaymentAt: new Date('2026-11-30T23:59:59Z') }), []);
  assert.deepEqual(checkNewPeriod({ period, existing: [], latestPaymentAt: FROM }).map((i) => i.code), ['past']);
  assert.deepEqual(checkNewPeriod({ period, existing: [period], latestPaymentAt: null }).map((i) => i.code), ['duplicate']);
  const many = Array.from({ length: MAX_TERM_PERIODS }, (_, i) => ({ ...period, effectiveFrom: new Date(Date.UTC(2020, 0, 1 + i)) }));
  assert.deepEqual(checkNewPeriod({ period, existing: many, latestPaymentAt: null }).map((i) => i.code), ['too_many']);
});

test('a period is removable only while no payment falls on or after its start', () => {
  const period = { effectiveFrom: FROM, kind: 'STANDARD', percentBps: null, switchAtCustomer: null, windowMonths: null, counter: 'CONTINUE' };
  assert.equal(canRemovePeriod(period, null), true);
  assert.equal(canRemovePeriod(period, new Date('2026-11-01T00:00:00Z')), true);
  assert.equal(canRemovePeriod(period, FROM), false);
});

