// Unit tests for the partner term periods' write-time gate
// (src/lib/affiliatePartnerTermsRule.ts, #4075). SYNTHETIC values only.
//
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// The gate imports the engine at run time (changedPaymentIds, #4239) by an extensionless path.
register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));
const { parseTermPeriod, checkNewPeriod, canRemovePeriod, changedPaymentIds, MAX_TERM_PERIODS } = await import('../../src/lib/affiliatePartnerTermsRule.ts');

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


// ── RESUME (#4239) ──────────────────────────────────────────────────────────

test('RESUME is a counting option of programme terms only', () => {
  const ok = parseTermPeriod({ kind: 'STANDARD', counter: 'RESUME' }, FROM);
  assert.equal(ok.ok, true);
  assert.equal(ok.period.counter, 'RESUME');
  assert.deepEqual(fields(parseTermPeriod({ kind: 'SPECIAL', percentBps: 2_500, counter: 'RESUME' }, FROM)), ['counter:combination']);
});

test('a RESUME period that would move an earned commission is refused; one that moves nothing is not', () => {
  // Synthetic plan (XTS, threshold 3): A under the plan, B and C in a 25 % campaign.
  const plan = {
    currency: 'XTS', tiers: [{ upToMinor: 1_000, commissionMinor: 300 }], topCommissionMinor: 700,
    percentBps: 1_500, switchAtCustomer: 3, boundaryCustomer: 'PERCENT', windowMonths: 6, payoutDays: 10,
    afterNotice: 'RUN_OUT', monthAligned: false, timeZone: 'Europe/Berlin',
  };
  const day = (n) => new Date(Date.UTC(2026, 0, 1) + n * 86_400_000);
  const pay = (id, customerId, n, amountMinor) => ({ id, customerId, amountMinor, currency: 'XTS', receivedAt: day(n) });
  const campaign = { effectiveFrom: day(50), kind: 'SPECIAL', percentBps: 2_500, switchAtCustomer: 1, windowMonths: 60, counter: 'CONTINUE' };
  const resume = { effectiveFrom: day(100), kind: 'STANDARD', percentBps: null, switchAtCustomer: null, windowMonths: null, counter: 'RESUME' };
  const partner = { noticeEffectiveAt: null };
  const base = [pay('p1', 'A', 0, 1_000), pay('p2', 'B', 60, 2_000), pay('p3', 'C', 70, 2_000)];

  // Nothing of A's after the campaign brought its count to 3: nothing moves.
  assert.deepEqual(changedPaymentIds({ plan, partner, payments: base, existing: [campaign], added: resume }), []);
  // A paid again after C: under CONTINUE that payment earned the percent (B and C
  // counted); RESUME would take it back, so the period is refused.
  const withA = [...base, pay('p4', 'A', 80, 1_000)];
  assert.deepEqual(changedPaymentIds({ plan, partner, payments: withA, existing: [campaign], added: resume }), ['p4']);
  // RESTART and CONTINUE periods after every payment never move anything.
  assert.deepEqual(changedPaymentIds({ plan, partner, payments: withA, existing: [campaign], added: { ...resume, counter: 'RESTART' } }), []);
});
