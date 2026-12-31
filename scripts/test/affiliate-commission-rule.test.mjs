// Unit tests for the affiliate commission engine (src/lib/affiliateCommissionRule.ts,
// docs/affiliate-module.md).
//
// Run: npm run test:unit
//
// Every plan here is SYNTHETIC — currency XTS (ISO 4217's code reserved for
// testing), round-but-odd numbers that resemble no real contract. A real
// organisation's rates are data and never appear in this repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCommissionPlan,
  tierCommissionMinor,
  percentCommissionMinor,
  addMonthsUtc,
  evaluatePartner,
  monthStartInZone,
  customerWindowEndsAt,
} from '../../src/lib/affiliateCommissionRule.ts';

const PLAN = Object.freeze({
  currency: 'XTS',
  tiers: [
    { upToMinor: 1_000, commissionMinor: 300 },
    { upToMinor: 3_000, commissionMinor: 700 },
  ],
  topCommissionMinor: 1_100,
  percentBps: 1_500, // 15 %
  switchAtCustomer: 3,
  boundaryCustomer: 'PERCENT',
  windowMonths: 6,
  payoutDays: 10,
  afterNotice: 'RUN_OUT',
});
const plan = (over = {}) => ({ ...PLAN, ...over });

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.parse('2026-01-10T09:00:00Z');
const at = (days) => new Date(T0 + days * DAY);
let seq = 0;
const pay = (customerId, days, amountMinor, extra = {}) => ({
  id: `p${String(++seq).padStart(4, '0')}`,
  customerId,
  amountMinor,
  currency: 'XTS',
  receivedAt: at(days),
  ...extra,
});
const ACTIVE = { noticeEffectiveAt: null };
const outcomes = (ev) => ev.payments.map((e) => (e.outcome.kind === 'NONE' ? `NONE:${e.outcome.reason}` : `${e.outcome.kind}:${e.outcome.amountMinor}`));

// ── plan validation ─────────────────────────────────────────────────────────

test('a complete plan parses', () => {
  const r = parseCommissionPlan(PLAN);
  assert.equal(r.ok, true);
  // A plan stored before #3845 reads as not month-aligned, in Berlin time.
  assert.deepEqual(r.plan, { ...PLAN, monthAligned: false, timeZone: 'Europe/Berlin' });
  const aligned = parseCommissionPlan({ ...PLAN, monthAligned: true, timeZone: 'America/New_York' });
  assert.deepEqual(aligned.plan, { ...PLAN, monthAligned: true, timeZone: 'America/New_York' });
});

test('month alignment and its zone are validated (#3845)', () => {
  const fields = (over) => parseCommissionPlan({ ...PLAN, ...over }).issues?.map((i) => `${i.field}:${i.code}`);
  assert.deepEqual(fields({ monthAligned: 'yes' }), ['monthAligned:type']);
  assert.deepEqual(fields({ timeZone: 'Mars/Olympus' }), ['timeZone:type']);
  assert.deepEqual(fields({ timeZone: '' }), ['timeZone:type']);
});

test('every problem is reported at once', () => {
  const r = parseCommissionPlan({ currency: 'eur', tiers: [{ upToMinor: 5, commissionMinor: -1 }, { upToMinor: 5, commissionMinor: 1 }], percentBps: 10_001, boundaryCustomer: 'X', payoutDays: 1.5 });
  assert.equal(r.ok, false);
  const got = r.issues.map((i) => `${i.field}:${i.code}`).sort();
  assert.deepEqual(got, [
    'afterNotice:required',
    'boundaryCustomer:type',
    'currency:type',
    'payoutDays:type',
    'percentBps:range',
    'tiers.0.commissionMinor:range',
    'tiers.1.upToMinor:order',
    'topCommissionMinor:required',
  ]);
});

test('a switch into a 0 % phase is refused', () => {
  const r = parseCommissionPlan(plan({ percentBps: 0 }));
  assert.equal(r.ok, false);
  assert.deepEqual(r.issues, [{ field: 'percentBps', code: 'combination' }]);
  assert.equal(parseCommissionPlan(plan({ percentBps: 0, switchAtCustomer: null })).ok, true);
});

test('garbage is refused, not thrown', () => {
  for (const v of [null, undefined, 42, 'plan', []]) assert.equal(parseCommissionPlan(v).ok, false);
});

// ── arithmetic ──────────────────────────────────────────────────────────────

test('tier bands are inclusive and leave no gap', () => {
  const p = plan();
  assert.equal(tierCommissionMinor(p, 1), 300);
  assert.equal(tierCommissionMinor(p, 1_000), 300);
  assert.equal(tierCommissionMinor(p, 1_001), 700); // one minor unit above a bound is the next band
  assert.equal(tierCommissionMinor(p, 3_000), 700);
  assert.equal(tierCommissionMinor(p, 3_001), 1_100);
  assert.equal(tierCommissionMinor(plan({ tiers: [] }), 1), 1_100);
});

test('percent rounds half up in integers', () => {
  const p = plan();
  assert.equal(percentCommissionMinor(p, 1_000), 150);
  assert.equal(percentCommissionMinor(p, 10), 2); // 1.5 → 2
  assert.equal(percentCommissionMinor(p, 9), 1); // 1.35 → 1
  assert.equal(percentCommissionMinor(plan({ percentBps: 3_333 }), 3), 1); // 0.9999 → 1
});

test('month arithmetic clamps to the last day of the month', () => {
  assert.equal(addMonthsUtc(new Date('2026-01-31T12:00:00Z'), 1).toISOString(), '2026-02-28T12:00:00.000Z');
  assert.equal(addMonthsUtc(new Date('2028-01-31T12:00:00Z'), 1).toISOString(), '2028-02-29T12:00:00.000Z');
  assert.equal(addMonthsUtc(new Date('2026-08-31T00:00:00Z'), 6).toISOString(), '2027-02-28T00:00:00.000Z');
  assert.equal(addMonthsUtc(new Date('2026-11-15T00:00:00Z'), 14).toISOString(), '2028-01-15T00:00:00.000Z');
});

// ── the partner timeline ────────────────────────────────────────────────────

test('before the switch: one tier per customer, later payments earn nothing', () => {
  const ev = evaluatePartner(plan(), ACTIVE, [pay('a', 0, 800), pay('a', 30, 800), pay('b', 40, 2_500)]);
  assert.deepEqual(outcomes(ev), ['TIER:300', 'NONE:BEFORE_SWITCH', 'TIER:700']);
  assert.equal(ev.switchedAt, null);
  assert.deepEqual(ev.customerOrder, ['a', 'b']);
});

test('the boundary customer switches the partner; percent is not retroactive', () => {
  const ps = [
    pay('a', 0, 800), // 1st customer: tier
    pay('a', 20, 800), // before the switch: nothing
    pay('b', 25, 5_000), // 2nd customer: tier (top)
    pay('c', 50, 2_000), // 3rd customer = switch, boundary PERCENT
    pay('a', 50, 800), // same instant as the switch: inclusive → percent
    pay('b', 60, 5_000), // after the switch: percent
    pay('d', 70, 2_000), // 4th customer: percent on its first payment
  ];
  const ev = evaluatePartner(plan(), ACTIVE, ps);
  assert.deepEqual(outcomes(ev), ['TIER:300', 'NONE:BEFORE_SWITCH', 'TIER:1100', 'PERCENT:300', 'PERCENT:120', 'PERCENT:750', 'PERCENT:300']);
  assert.equal(ev.switchedAt.toISOString(), at(50).toISOString());
});

test('boundary TIER: the switching customer still gets its tier', () => {
  const ev = evaluatePartner(plan({ boundaryCustomer: 'TIER' }), ACTIVE, [pay('a', 0, 800), pay('b', 1, 800), pay('c', 2, 800), pay('a', 3, 800)]);
  assert.deepEqual(outcomes(ev), ['TIER:300', 'TIER:300', 'TIER:300', 'PERCENT:120']);
});

test('no switch configured: tiers only, forever', () => {
  const ev = evaluatePartner(plan({ switchAtCustomer: null }), ACTIVE, [pay('a', 0, 800), pay('b', 1, 800), pay('c', 2, 800), pay('d', 3, 800), pay('a', 9, 800)]);
  assert.deepEqual(outcomes(ev), ['TIER:300', 'TIER:300', 'TIER:300', 'TIER:300', 'NONE:BEFORE_SWITCH']);
});

test('percent from the very first customer', () => {
  const ev = evaluatePartner(plan({ switchAtCustomer: 1, tiers: [], topCommissionMinor: 0 }), ACTIVE, [pay('a', 0, 1_000), pay('a', 30, 1_000)]);
  assert.deepEqual(outcomes(ev), ['PERCENT:150', 'PERCENT:150']);
});

test('the window closes per customer, measured from its first payment', () => {
  const p = plan({ switchAtCustomer: 1 });
  const first = pay('a', 0, 1_000);
  const ev = evaluatePartner(p, ACTIVE, [first, pay('a', 150, 1_000), { ...pay('a', 0, 1_000), receivedAt: addMonthsUtc(first.receivedAt, 6) }]);
  assert.deepEqual(outcomes(ev), ['PERCENT:150', 'PERCENT:150', 'NONE:WINDOW_CLOSED']);
  assert.equal(ev.payments[0].windowEndsAt.toISOString(), addMonthsUtc(first.receivedAt, 6).toISOString());
  assert.equal(evaluatePartner(plan({ switchAtCustomer: 1, windowMonths: null }), ACTIVE, [pay('z', 0, 100), pay('z', 3_000, 100)]).payments[1].outcome.kind, 'PERCENT');
});

test('ordinals follow first-payment DATE, not entry order (a back-dated entry)', () => {
  // Entered in this order; `late` is back-dated to before `x`.
  const x = pay('x', 10, 800);
  const y = pay('y', 20, 800);
  const late = pay('late', 5, 800);
  const ev = evaluatePartner(plan({ switchAtCustomer: 3 }), ACTIVE, [x, y, late, pay('x', 30, 800)]);
  assert.deepEqual(ev.customerOrder, ['late', 'x', 'y']);
  assert.deepEqual(ev.payments.map((e) => e.customerOrdinal), [2, 3, 1, 2]);
  // y is now the 3rd customer: it switches the partner at day 20, so x's day-30 payment earns percent.
  assert.deepEqual(outcomes(ev), ['TIER:300', 'PERCENT:120', 'TIER:300', 'PERCENT:120']);
});

test('the same history in any input order gives the same answer', () => {
  const ps = [pay('a', 0, 800), pay('b', 1, 2_000), pay('c', 2, 4_000), pay('a', 3, 800), pay('c', 3, 4_000)];
  const fwd = evaluatePartner(plan(), ACTIVE, ps);
  const rev = evaluatePartner(plan(), ACTIVE, [...ps].reverse());
  const key = (ev) => Object.fromEntries(ev.payments.map((e) => [e.paymentId, e.outcome]));
  assert.deepEqual(key(rev), key(fwd));
});

test('payments that are not payments never make a paying customer', () => {
  const ps = [pay('a', 0, 0), pay('a', 1, -500), pay('a', 2, 12.5), pay('b', 3, 800, { currency: 'XXX' }), pay('a', 4, 800)];
  const ev = evaluatePartner(plan(), ACTIVE, ps);
  assert.deepEqual(outcomes(ev), ['NONE:NOT_A_PAYMENT', 'NONE:NOT_A_PAYMENT', 'NONE:NOT_A_PAYMENT', 'NONE:CURRENCY_MISMATCH', 'TIER:300']);
  assert.deepEqual(ev.customerOrder, ['a']); // the zero payment on day 0 did not make `a` a customer on day 0
});

// ── termination ─────────────────────────────────────────────────────────────

test('a customer first paying after the termination earns nothing and never switches the partner', () => {
  const notice = { noticeEffectiveAt: at(30) };
  const ps = [pay('a', 0, 800), pay('b', 10, 800), pay('c', 30, 800), pay('a', 40, 800)];
  const ev = evaluatePartner(plan(), notice, ps);
  assert.deepEqual(outcomes(ev), ['TIER:300', 'TIER:300', 'NONE:NEW_CUSTOMER_AFTER_NOTICE', 'NONE:BEFORE_SWITCH']);
  assert.equal(ev.switchedAt, null); // c would have been the 3rd customer
  assert.equal(ev.payments[2].customerOrdinal, null);
});

test('RUN_OUT: existing customers keep earning inside their window after the termination', () => {
  const ps = [pay('a', 0, 800), pay('b', 1, 800), pay('c', 2, 800), pay('a', 40, 800), pay('a', 400, 800)];
  const ev = evaluatePartner(plan({ afterNotice: 'RUN_OUT' }), { noticeEffectiveAt: at(30) }, ps);
  assert.deepEqual(outcomes(ev), ['TIER:300', 'TIER:300', 'PERCENT:120', 'PERCENT:120', 'NONE:WINDOW_CLOSED']);
});

test('STOP_ALL: nothing accrues at or after the termination', () => {
  const ps = [pay('a', 0, 800), pay('b', 1, 800), pay('c', 2, 800), pay('a', 30, 800), pay('b', 40, 800)];
  const ev = evaluatePartner(plan({ afterNotice: 'STOP_ALL' }), { noticeEffectiveAt: at(30) }, ps);
  assert.deepEqual(outcomes(ev), ['TIER:300', 'TIER:300', 'PERCENT:120', 'NONE:AFTER_NOTICE', 'NONE:AFTER_NOTICE']);
});

test('due date is receivedAt + payoutDays, and only when something accrues', () => {
  const ev = evaluatePartner(plan(), ACTIVE, [pay('a', 0, 800), pay('a', 5, 800)]);
  assert.equal(ev.payments[0].dueAt.toISOString(), at(10).toISOString());
  assert.equal(ev.payments[1].dueAt, null);
});

// ── month-aligned plans (#3845) ─────────────────────────────────────────────
// Synthetic: 3rd customer switches, 15 %, 24-month window, Berlin months.
const ALIGNED = plan({ monthAligned: true, timeZone: 'Europe/Berlin', windowMonths: 24 });
const on = (customerId, iso, amountMinor, extra = {}) => ({ id: `p${String(++seq).padStart(4, '0')}`, customerId, amountMinor, currency: 'XTS', receivedAt: new Date(iso), ...extra });

test('the start of a month in a zone, across DST and the year end', () => {
  // Berlin: winter UTC+1, summer UTC+2.
  assert.equal(monthStartInZone(new Date('2026-03-15T12:00:00Z'), 'Europe/Berlin').toISOString(), '2026-02-28T23:00:00.000Z');
  assert.equal(monthStartInZone(new Date('2026-07-15T12:00:00Z'), 'Europe/Berlin').toISOString(), '2026-06-30T22:00:00.000Z');
  // 23:30 UTC on 31 Mar is already 1 Apr in Berlin.
  assert.equal(monthStartInZone(new Date('2026-03-31T22:30:00Z'), 'Europe/Berlin').toISOString(), '2026-03-31T22:00:00.000Z');
  assert.equal(monthStartInZone(new Date('2026-12-20T00:00:00Z'), 'Europe/Berlin', 1).toISOString(), '2026-12-31T23:00:00.000Z');
  assert.equal(monthStartInZone(new Date('2026-01-10T00:00:00Z'), 'Europe/Berlin', 24).toISOString(), '2027-12-31T23:00:00.000Z');
  assert.equal(monthStartInZone(new Date('2026-05-10T00:00:00Z'), 'UTC').toISOString(), '2026-05-01T00:00:00.000Z');
});

test('month-aligned: the percent starts at the beginning of the switch month, not retroactively before it', () => {
  const ps = [
    on('a', '2026-01-05T10:00:00Z', 800), // 1st customer: tier
    on('b', '2026-02-03T10:00:00Z', 800), // 2nd customer: tier
    on('a', '2026-02-20T10:00:00Z', 800), // last month: before the switch month → nothing
    on('a', '2026-03-02T10:00:00Z', 800), // switch month, before the 3rd customer → percent now
    on('b', '2026-03-10T10:00:00Z', 1_000), // same → percent
    on('c', '2026-03-20T10:00:00Z', 2_000), // 3rd customer = switch (boundary PERCENT)
  ];
  const ev = evaluatePartner(ALIGNED, ACTIVE, ps);
  assert.deepEqual(outcomes(ev), ['TIER:300', 'TIER:300', 'NONE:BEFORE_SWITCH', 'PERCENT:120', 'PERCENT:150', 'PERCENT:300']);
  assert.equal(ev.switchedAt.toISOString(), '2026-02-28T23:00:00.000Z');
  // Not aligned, the same history pays nothing before the 3rd customer's payment.
  assert.deepEqual(outcomes(evaluatePartner(plan({ windowMonths: 24 }), ACTIVE, ps)), ['TIER:300', 'TIER:300', 'NONE:BEFORE_SWITCH', 'NONE:BEFORE_SWITCH', 'NONE:BEFORE_SWITCH', 'PERCENT:300']);
});

test('month-aligned: a customer before the Nth first paying in the switch month keeps its one-off commission only', () => {
  const ps = [
    on('a', '2026-03-01T10:00:00Z', 800),
    on('b', '2026-03-05T10:00:00Z', 2_500), // 2nd customer, same month as the switch
    on('c', '2026-03-20T10:00:00Z', 2_000), // 3rd = switch
    on('b', '2026-04-05T10:00:00Z', 2_500), // later → percent
  ];
  assert.deepEqual(outcomes(evaluatePartner(ALIGNED, ACTIVE, ps)), ['TIER:300', 'TIER:700', 'PERCENT:300', 'PERCENT:375']);
});

test('month-aligned: the window runs whole months from the first paying month', () => {
  const p = plan({ monthAligned: true, timeZone: 'Europe/Berlin', windowMonths: 24, switchAtCustomer: 1 });
  const ps = [
    on('a', '2026-01-20T10:00:00Z', 1_000),
    on('a', '2027-12-31T22:59:59Z', 1_000), // 23:59:59 on 31 Dec 2027 in Berlin: still inside
    on('a', '2027-12-31T23:00:00Z', 1_000), // 1 Jan 2028 in Berlin: closed
  ];
  const ev = evaluatePartner(p, ACTIVE, ps);
  assert.deepEqual(outcomes(ev), ['PERCENT:150', 'PERCENT:150', 'NONE:WINDOW_CLOSED']);
  assert.equal(ev.payments[0].windowEndsAt.toISOString(), '2027-12-31T23:00:00.000Z');
  assert.equal(customerWindowEndsAt(p, new Date('2026-01-20T10:00:00Z')).toISOString(), '2027-12-31T23:00:00.000Z');
  // A helper caller passing only the window keeps the old day-to-day reading.
  assert.equal(customerWindowEndsAt({ windowMonths: 24 }, new Date('2026-01-20T10:00:00Z')).toISOString(), '2028-01-20T10:00:00.000Z');
});

test('the tier is chosen by the list price when known; the percent earns on what was paid', () => {
  const ps = [
    pay('a', 0, 800, { listAmountMinor: 2_500 }), // paid 8.00, list 25.00 → band 2 (700)
    pay('b', 1, 5_000, { listAmountMinor: null }), // no list amount → paid amount picks the band (top)
    pay('c', 2, 1_000, { listAmountMinor: 9_000 }), // 3rd = switch, boundary PERCENT: 15 % of paid
    pay('a', 3, 2_000, { listAmountMinor: 9_000 }), // percent on paid
  ];
  assert.deepEqual(outcomes(evaluatePartner(plan(), ACTIVE, ps)), ['TIER:700', 'TIER:1100', 'PERCENT:150', 'PERCENT:300']);
});

// ── partner term periods (#4075) ────────────────────────────────────────────

const SPECIAL = { effectiveFrom: at(-1), kind: 'SPECIAL', percentBps: 2_500, switchAtCustomer: 1, windowMonths: 60, counter: 'CONTINUE' };
const periodsWith = (counter) => [SPECIAL, { effectiveFrom: at(100), kind: 'STANDARD', percentBps: null, switchAtCustomer: null, windowMonths: null, counter }];
function history() {
  return [
    pay('A', 0, 1_000),
    pay('B', 10, 2_000),
    pay('A', 50, 1_000),
    pay('C', 120, 2_000), // first paid under the second period
    pay('D', 130, 4_000),
    pay('D', 140, 4_000),
    pay('A', 150, 1_000), // an old customer pays after the change
  ];
}

test('no periods, empty periods: exactly the plan', () => {
  const h = history();
  const plain = evaluatePartner(plan(), ACTIVE, h);
  assert.deepEqual(evaluatePartner(plan(), { ...ACTIVE, termPeriods: [] }, h), plain);
  assert.equal(plain.current.paying, 4);
  assert.deepEqual(plain.current.plan, plan());
});

test('a special period: its customers earn its rate from its threshold, and keep it after the period ends (CONTINUE)', () => {
  const ev = evaluatePartner(plan(), { ...ACTIVE, termPeriods: periodsWith('CONTINUE') }, history());
  assert.deepEqual(outcomes(ev), [
    'PERCENT:250', // A: 1st customer, special threshold 1 → 25 %
    'PERCENT:500', // B: 25 %
    'PERCENT:250', // A again
    'PERCENT:300', // C: standard terms; counting continued, 3rd customer = the plan's threshold → 15 %
    'PERCENT:600', // D: 15 %
    'PERCENT:600',
    'PERCENT:250', // A after the change: still its own 25 %
  ]);
  // The special window (60 months) for A, the plan's (6) for C.
  assert.equal(ev.payments[0].windowEndsAt.toISOString(), addMonthsUtc(at(0), 60).toISOString());
  assert.equal(ev.payments[3].windowEndsAt.toISOString(), addMonthsUtc(at(120), 6).toISOString());
  assert.equal(ev.current.paying, 4);
  assert.equal(ev.current.plan.percentBps, 1_500);
  assert.equal(ev.switchedAt.toISOString(), at(120).toISOString());
  assert.deepEqual(ev.payments.map((p) => p.customerOrdinal), [1, 2, 1, 3, 4, 4, 1]);
});

test('RESTART: the new period counts from zero, the old customers are not touched', () => {
  const ev = evaluatePartner(plan(), { ...ACTIVE, termPeriods: periodsWith('RESTART') }, history());
  assert.deepEqual(outcomes(ev), [
    'PERCENT:250',
    'PERCENT:500',
    'PERCENT:250',
    'TIER:700', // C: 1st customer of the new count, below the plan's threshold 3
    'TIER:1100', // D: 2nd
    'NONE:BEFORE_SWITCH', // D again: this segment has not switched
    'PERCENT:250', // A: the old segment switched long ago
  ]);
  assert.deepEqual(ev.payments.map((p) => p.customerOrdinal), [1, 2, 1, 1, 2, 2, 1]);
  assert.equal(ev.current.paying, 2);
  assert.equal(ev.switchedAt, null);
  assert.equal(ev.anySwitched, true);
});

test('a period that starts after every payment changes nothing already earned', () => {
  const h = history();
  const before = evaluatePartner(plan(), ACTIVE, h);
  const later = { effectiveFrom: at(400), kind: 'SPECIAL', percentBps: 3_000, switchAtCustomer: 1, windowMonths: null, counter: 'RESTART' };
  const after = evaluatePartner(plan(), { ...ACTIVE, termPeriods: [later] }, h);
  assert.deepEqual(outcomes(after), outcomes(before));
  // …but a new customer now gets the special terms.
  assert.equal(after.current.plan.percentBps, 3_000);
  assert.equal(after.current.paying, 0);
});

// ── RESUME (#4239) ──────────────────────────────────────────────────────────
// Plan threshold 3. A pays under the plan; B and C during a special campaign
// (25 %, from customer 1); then the plan again, RESUMING the count from before
// the campaign: D is the plan's 2nd customer, E its 3rd (the switch).
const CAMPAIGN = { effectiveFrom: at(50), kind: 'SPECIAL', percentBps: 2_500, switchAtCustomer: 1, windowMonths: 60, counter: 'CONTINUE' };
const resumeAfter = (counter, from = 100) => [CAMPAIGN, { effectiveFrom: at(from), kind: 'STANDARD', percentBps: null, switchAtCustomer: null, windowMonths: null, counter }];
function campaign() {
  return [
    pay('A', 0, 1_000), // plan, 1st
    pay('B', 60, 2_000), // campaign
    pay('C', 70, 2_000), // campaign
    pay('A', 80, 1_000), // A again, during the campaign
    pay('D', 120, 2_000), // plan again
    pay('E', 130, 2_000),
    pay('A', 140, 1_000),
    pay('D', 150, 2_000),
  ];
}

test('RESUME: the campaign customers keep their terms but do not count; the plan count carries on', () => {
  const ev = evaluatePartner(plan(), { ...ACTIVE, termPeriods: resumeAfter('RESUME') }, campaign());
  assert.deepEqual(outcomes(ev), [
    'TIER:300', // A: plan customer no. 1
    'PERCENT:500', // B: campaign, 25 % from its 1st customer
    'PERCENT:500', // C: 25 %
    'NONE:BEFORE_SWITCH', // A: the plan count (A alone) has not switched — B and C do not count
    'TIER:700', // D: plan customer no. 2
    'PERCENT:300', // E: no. 3 = the plan's threshold → 15 %
    'PERCENT:150', // A: its count switched with E
    'PERCENT:300', // D: likewise
  ]);
  assert.deepEqual(ev.payments.map((p) => p.customerOrdinal), [1, 2, 3, 1, 2, 3, 1, 2]);
  assert.equal(ev.current.paying, 3);
  assert.equal(ev.switchedAt.toISOString(), at(130).toISOString());
  // The campaign customers keep their own window, after the campaign too.
  assert.equal(ev.payments[1].windowEndsAt.toISOString(), addMonthsUtc(at(60), 60).toISOString());
});

test('RESUME versus CONTINUE and RESTART on the same history', () => {
  const kinds = (counter) => evaluatePartner(plan(), { ...ACTIVE, termPeriods: resumeAfter(counter) }, campaign()).payments.map((p) => p.customerOrdinal);
  assert.deepEqual(kinds('CONTINUE'), [1, 2, 3, 1, 4, 5, 1, 4]); // D is no. 4
  assert.deepEqual(kinds('RESTART'), [1, 2, 3, 1, 1, 2, 1, 1]); // D is no. 1
  assert.deepEqual(kinds('RESUME'), [1, 2, 3, 1, 2, 3, 1, 2]); // D is no. 2
});

test('RESUME: a plan count that had switched before the campaign stays switched', () => {
  const h = [pay('A', 0, 1_000), pay('B', 5, 1_000), pay('C', 10, 1_000), pay('X', 60, 2_000), pay('D', 120, 2_000)];
  const ev = evaluatePartner(plan(), { ...ACTIVE, termPeriods: resumeAfter('RESUME') }, h);
  assert.deepEqual(outcomes(ev), ['TIER:300', 'TIER:300', 'PERCENT:150', 'PERCENT:500', 'PERCENT:300']);
  assert.deepEqual(ev.payments.map((p) => p.customerOrdinal), [1, 2, 3, 4, 4]); // X: 4th of the campaign's own (continued) count; D: 4th of the resumed one
});

test('RESUME skips every period between it and the STANDARD period it resumes', () => {
  const periods = [
    CAMPAIGN,
    { effectiveFrom: at(65), kind: 'SPECIAL', percentBps: 3_000, switchAtCustomer: 1, windowMonths: null, counter: 'RESTART' },
    { effectiveFrom: at(100), kind: 'STANDARD', percentBps: null, switchAtCustomer: null, windowMonths: null, counter: 'RESUME' },
  ];
  const ev = evaluatePartner(plan(), { ...ACTIVE, termPeriods: periods }, campaign());
  // B in the first campaign, C in the second (its own count): D is still no. 2.
  assert.deepEqual(ev.payments.map((p) => p.customerOrdinal), [1, 2, 1, 1, 2, 3, 1, 2]);
  assert.deepEqual(outcomes(ev).slice(1, 3), ['PERCENT:500', 'PERCENT:600']);
});

test('RESUME without a campaign before it counts like CONTINUE', () => {
  const only = [{ effectiveFrom: at(100), kind: 'STANDARD', percentBps: null, switchAtCustomer: null, windowMonths: null, counter: 'RESUME' }];
  const h = campaign();
  assert.deepEqual(outcomes(evaluatePartner(plan(), { ...ACTIVE, termPeriods: only }, h)), outcomes(evaluatePartner(plan(), ACTIVE, h)));
});

test('a special period without a value inherits the plan for it', () => {
  const ev = evaluatePartner(plan(), { ...ACTIVE, termPeriods: [{ ...SPECIAL, switchAtCustomer: null, windowMonths: null }] }, history());
  // Threshold stays the plan's 3: A and B one-off, C (3rd) 25 %.
  assert.deepEqual(outcomes(ev).slice(0, 4), ['TIER:300', 'TIER:700', 'NONE:BEFORE_SWITCH', 'PERCENT:500']);
});

test('a special threshold on a tier-only plan switches nothing (no 0 % phase)', () => {
  const tierOnly = plan({ percentBps: 0, switchAtCustomer: null });
  const periods = [{ ...SPECIAL, percentBps: null, windowMonths: null, switchAtCustomer: 1 }];
  const h = [pay('A', 0, 1_000), pay('A', 5, 1_000), pay('B', 6, 1_000)];
  assert.deepEqual(outcomes(evaluatePartner(tierOnly, { ...ACTIVE, termPeriods: periods }, h)), outcomes(evaluatePartner(tierOnly, ACTIVE, h)));
  assert.deepEqual(outcomes(evaluatePartner(tierOnly, ACTIVE, h)), ['TIER:300', 'NONE:BEFORE_SWITCH', 'TIER:300']);
});

test('current terms are the period holding `now`; a future period is not current yet', () => {
  const future = { effectiveFrom: at(400), kind: 'STANDARD', percentBps: null, switchAtCustomer: null, windowMonths: null, counter: 'RESTART' };
  const periods = [SPECIAL, future];
  const h = history();
  const today = evaluatePartner(plan(), { ...ACTIVE, termPeriods: periods, now: at(200) }, h);
  assert.equal(today.current.plan.percentBps, 2_500);
  assert.equal(today.current.paying, 4);
  assert.equal(today.switchedAt.toISOString(), at(0).toISOString());
  const later = evaluatePartner(plan(), { ...ACTIVE, termPeriods: periods, now: at(401) }, h);
  assert.equal(later.current.plan.percentBps, 1_500);
  assert.equal(later.current.paying, 0);
  assert.equal(later.switchedAt, null);
  // What each payment earns does not depend on `now`.
  assert.deepEqual(outcomes(today), outcomes(later));
});

// ── billing (service) month (#4864) ─────────────────────────────────────────

const ym = (s) => new Date(`${s}-01T00:00:00Z`); // a billing month, as stored
const day = (s) => new Date(`${s}T00:00:00Z`); // a calendar day, as stored
const svc = (customerId, month, received, amountMinor = 1_000) => ({
  id: `s${String(++seq).padStart(4, '0')}`,
  customerId,
  amountMinor,
  currency: 'XTS',
  receivedAt: day(received),
  servicePeriod: ym(month),
});

test('billing month: the 24th month paid after the window still earns, the 25th does not', () => {
  const p = plan({ monthAligned: true, timeZone: 'Europe/Berlin', windowMonths: 24, switchAtCustomer: 1 });
  const payments = [
    svc('c1', '2027-01', '2027-02-05'), // month 1 (a partial month counts as one)
    svc('c1', '2028-12', '2029-02-20'), // month 24, paid two months late
    svc('c1', '2029-01', '2029-01-25'), // month 25, paid on time
  ];
  const ev = evaluatePartner(p, ACTIVE, payments);
  assert.deepEqual(outcomes(ev), ['PERCENT:150', 'PERCENT:150', 'NONE:WINDOW_CLOSED']);
  // The window is named by the billing month, the due date by the day received.
  assert.equal(ev.payments[1].windowEndsAt.toISOString(), '2028-12-31T23:00:00.000Z');
  assert.equal(ev.payments[1].dueAt.toISOString(), new Date(day('2029-02-20').getTime() + 10 * DAY).toISOString());
});

test('billing month: without it the same late payment is judged by the day received (unchanged)', () => {
  const p = plan({ monthAligned: true, timeZone: 'Europe/Berlin', windowMonths: 24, switchAtCustomer: 1 });
  const strip = ({ servicePeriod, ...rest }) => rest;
  const payments = [svc('c1', '2027-01', '2027-02-05'), svc('c1', '2028-12', '2029-02-20')].map(strip);
  assert.deepEqual(outcomes(evaluatePartner(p, ACTIVE, payments)), ['PERCENT:150', 'NONE:WINDOW_CLOSED']);
});

test('billing month: customers are numbered by their first billing month, not by when they paid', () => {
  const payments = [svc('late', '2027-02', '2027-03-20'), svc('early', '2027-03', '2027-03-10')];
  const ev = evaluatePartner(plan({ switchAtCustomer: null }), ACTIVE, payments);
  assert.deepEqual(ev.customerOrder, ['late', 'early']);
});

test('billing month: the percent switch is by billing month and never reaches back', () => {
  const p = plan({ monthAligned: true, timeZone: 'Europe/Berlin', windowMonths: 24, switchAtCustomer: 2 });
  const payments = [
    svc('c1', '2027-01', '2027-02-05'), // customer 1: tier
    svc('c2', '2027-03', '2027-04-05'), // customer 2 starts the percent phase from March
    svc('c1', '2027-02', '2027-05-01'), // February, paid after the switch: still before it
    svc('c1', '2027-03', '2027-04-01'), // March: percent
  ];
  assert.deepEqual(outcomes(evaluatePartner(p, ACTIVE, payments)), ['TIER:300', 'PERCENT:150', 'NONE:BEFORE_SWITCH', 'PERCENT:150']);
});

test('billing month: a month before the termination paid after it still earns (STOP_ALL)', () => {
  const p = plan({ afterNotice: 'STOP_ALL', switchAtCustomer: 1, windowMonths: 24, monthAligned: true, timeZone: 'Europe/Berlin' });
  const partner = { noticeEffectiveAt: day('2027-06-01') };
  const payments = [svc('c1', '2027-01', '2027-02-05'), svc('c1', '2027-05', '2027-07-10'), svc('c1', '2027-06', '2027-07-10')];
  assert.deepEqual(outcomes(evaluatePartner(p, partner, payments)), ['PERCENT:150', 'PERCENT:150', 'NONE:AFTER_NOTICE']);
  // A customer whose first billing month lies before the termination is eligible
  // even though its first payment arrived after it.
  const late = [svc('c2', '2027-05', '2027-06-20')];
  assert.deepEqual(outcomes(evaluatePartner(p, partner, late)), ['PERCENT:150']);
});

test('billing month: a zone west of UTC reads the 1st as the same month', () => {
  const p = plan({ monthAligned: true, timeZone: 'America/New_York', windowMonths: 1, switchAtCustomer: 1 });
  const payments = [svc('c1', '2027-01', '2027-01-20'), svc('c1', '2027-02', '2027-02-20')];
  const ev = evaluatePartner(p, ACTIVE, payments);
  assert.deepEqual(outcomes(ev), ['PERCENT:150', 'NONE:WINDOW_CLOSED']);
  assert.equal(ev.payments[0].windowEndsAt.toISOString(), '2027-02-01T05:00:00.000Z');
});

test('billing month: a later payment of the same month keeps out of the first-payment role', () => {
  // A payment recorded before the column (no billing month) and a later one entered
  // with its month: one month, so the receipt order decides who is first.
  const p = plan({ monthAligned: true, timeZone: 'Europe/Berlin', windowMonths: 24, switchAtCustomer: 3 });
  const old = { ...pay('c1', 0, 6_000), receivedAt: day('2026-11-10') };
  const late = svc('c1', '2026-11', '2026-12-28', 1_000);
  const ev = evaluatePartner(p, ACTIVE, [late, old]);
  assert.deepEqual(outcomes(ev), ['NONE:BEFORE_SWITCH', 'TIER:1100']);
});

// ── directly-paid customers: the one-off commission set by hand (#4863) ─────

test('manual tier: held until a base is entered, then the tier is chosen by it', () => {
  const p = plan({ switchAtCustomer: 3 });
  const payments = [pay('c1', 0, 500), pay('c1', 31, 2_500), pay('c2', 1, 500)];
  // c1 needs a hand-set base, none entered yet: nothing on its first payment; c2 as always.
  const waiting = evaluatePartner(p, { ...ACTIVE, manualTier: new Map([['c1', null]]) }, payments);
  assert.deepEqual(outcomes(waiting), ['NONE:MANUAL_TIER_PENDING', 'NONE:BEFORE_SWITCH', 'TIER:300']);
  // The customer still counts as a paying customer (its ordinal and window stand).
  assert.equal(waiting.payments[0].customerOrdinal, 1);
  // Entered: the band of the entered base, not of the short first invoice.
  const set = evaluatePartner(p, { ...ACTIVE, manualTier: new Map([['c1', 2_500]]) }, payments);
  assert.deepEqual(outcomes(set), ['TIER:700', 'NONE:BEFORE_SWITCH', 'TIER:300']);
});

test('manual tier: a first payment in the percent phase is not affected', () => {
  const p = plan({ switchAtCustomer: 1 });
  const ev = evaluatePartner(p, { ...ACTIVE, manualTier: new Map([['c1', null]]) }, [pay('c1', 0, 1_000)]);
  assert.deepEqual(outcomes(ev), ['PERCENT:150']);
});
