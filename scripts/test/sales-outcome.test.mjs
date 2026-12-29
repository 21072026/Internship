// Unit tests for the sales report's rule — src/lib/salesOutcomeRule.ts (#4273).
//
// The property that matters most: the report's won and lost are the team page's
// (wonCountsByOwner / lostCountsByOwner) for the same window, whatever the chain.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { lostCountsByOwner, wonCountsByOwner } from '../../src/lib/salesTargetRule.ts';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));
const { dealOutcomes, lossReasons, parseSalesReportPeriod, salesReportRange, summarizeOutcomes } = await import('../../src/lib/salesOutcomeRule.ts');

const KEYS = { won: ['WON', 'LIVE'], lost: ['LOST'] };
const YEAR = { gte: new Date('2026-01-01T00:00:00Z'), lt: new Date('2027-01-01T00:00:00Z') };
const at = (day) => Date.parse(`${day}T00:00:00Z`);
const move = (fromStatus, toStatus, day, reasonCode = null) => ({ fromStatus, toStatus, at: at(day), reasonCode });
const deal = (id, ownerId, start, moves, extra = {}) => ({ id, ownerId, startedAt: at(start), moves, previousId: null, lifecycleState: 'ACTIVE', ...extra });

const CORPUS = [
  deal('win', 'a', '2026-03-01', [move('NEW', 'TRIAL', '2026-03-05'), move('TRIAL', 'WON', '2026-03-11')]),
  deal('loss', 'a', '2026-03-01', [move('NEW', 'LOST', '2026-04-01', 'PRICE')]),
  deal('lossNoReason', 'b', '2026-03-01', [move('NEW', 'LOST', '2026-04-01')]),
  // Won last year, cancelled this year: a loss, but not a lost sale.
  deal('cancelled', 'b', '2025-10-01', [move('NEW', 'WON', '2025-11-01'), move('WON', 'LOST', '2026-02-01', 'CUSTOMER_CANCELLED')]),
  // Imported as a customer: never a win; its cancellation is a customer's.
  deal('imported', 'b', '2026-01-02', [move('LIVE', 'LOST', '2026-05-01', 'CUSTOMER_CANCELLED')]),
  // Handed over, won by the second owner: days count from the first link.
  deal('h1', 'a', '2026-05-01', [move('NEW', 'TRIAL', '2026-05-02')], { lifecycleState: 'ENDED_REASSIGNED' }),
  deal('h2', 'b', '2026-05-10', [move('TRIAL', 'WON', '2026-05-21')], { previousId: 'h1' }),
  // Lost, won back: the new journey starts at the win-back.
  deal('c1', 'a', '2026-01-05', [move('NEW', 'LOST', '2026-02-05', 'COMPETITOR')], { lifecycleState: 'ENDED_CHURNED' }),
  deal('c2', 'a', '2026-06-01', [move('TRIAL', 'WON', '2026-06-08')], { previousId: 'c1' }),
  // Lost and handed over on the lost stage: one loss, the first owner's.
  deal('l1', 'a', '2026-01-05', [move('NEW', 'LOST', '2026-02-05', 'PRICE')], { lifecycleState: 'ENDED_REASSIGNED' }),
  deal('l2', 'b', '2026-02-10', [move('LOST', 'TRIAL', '2026-02-11')], { previousId: 'l1' }),
  // Won, handed over, lost by the next owner: that was a customer.
  deal('w1', 'a', '2026-01-05', [move('NEW', 'WON', '2026-02-05')], { lifecycleState: 'ENDED_REASSIGNED' }),
  deal('w2', 'b', '2026-02-10', [move('WON', 'LOST', '2026-07-01', 'CUSTOMER_CANCELLED')], { previousId: 'w1' }),
];

test('won and lost are the team page’s, per owner, in every window', () => {
  const months = Array.from({ length: 12 }, (_, m) => ({ gte: new Date(Date.UTC(2026, m, 1)), lt: new Date(Date.UTC(2026, m + 1, 1)) }));
  for (const range of [YEAR, ...months]) {
    const outcomes = dealOutcomes(CORPUS, KEYS, range);
    const count = (result) => {
      const m = {};
      for (const o of outcomes) if (o.result === result) m[o.ownerId] = (m[o.ownerId] ?? 0) + 1;
      return m;
    };
    assert.deepEqual(count('won'), { ...Object.fromEntries(wonCountsByOwner(CORPUS, KEYS.won, range)) });
    assert.deepEqual(count('lost'), { ...Object.fromEntries(lostCountsByOwner(CORPUS, KEYS.lost, range)) });
  }
});

test('days to win: a hand-over continues the journey, a win-back starts a new one', () => {
  const days = Object.fromEntries(dealOutcomes(CORPUS, KEYS, YEAR).filter((o) => o.result === 'won').map((o) => [o.relationId, o.days]));
  assert.deepEqual(days, { win: 10, h2: 20, c2: 7, w1: 31 });
});

test('a win dated before the record has no duration, and is still a win', () => {
  const [o] = dealOutcomes([deal('x', 'a', '2026-03-10', [move('NEW', 'WON', '2026-03-01')])], KEYS, YEAR);
  assert.equal(o.result, 'won');
  assert.equal(o.days, null);
  assert.equal(summarizeOutcomes([o]).medianDays, null);
});

test('a cancelled customer is a loss, but not in the win rate', () => {
  const outcomes = dealOutcomes(CORPUS, KEYS, YEAR);
  assert.deepEqual(outcomes.filter((o) => o.wasCustomer).map((o) => o.relationId).sort(), ['cancelled', 'imported', 'w2']);
  // 4 won, 7 lost of which 3 were customers → 4 of 8 decided sales.
  assert.deepEqual(summarizeOutcomes(outcomes), { won: 4, lost: 7, cancelled: 3, winRate: 50, medianDays: 15, averageDays: 17 });
});

test('nothing decided: no rate and no duration, never 0', () => {
  assert.deepEqual(summarizeOutcomes([]), { won: 0, lost: 0, cancelled: 0, winRate: null, medianDays: null, averageDays: null });
  assert.deepEqual(lossReasons([]), []);
});

test('loss reasons add up to the losses, unspecified last', () => {
  const reasons = lossReasons(dealOutcomes(CORPUS, KEYS, YEAR));
  assert.deepEqual(reasons.map((r) => [r.reason, r.count, r.share]), [
    ['CUSTOMER_CANCELLED', 3, 43],
    ['PRICE', 2, 29],
    ['COMPETITOR', 1, 14],
    ['UNSPECIFIED', 1, 14],
  ]);
});

test('periods are whole UTC months, across the year’s edge too', () => {
  const iso = (p, now) => Object.values(salesReportRange(p, new Date(now))).map((d) => d.toISOString().slice(0, 10));
  assert.deepEqual(iso('week', '2026-12-29T12:00:00Z'), ['2026-12-28', '2027-01-04']);
  assert.deepEqual(iso('month', '2026-12-29T12:00:00Z'), ['2026-12-01', '2027-01-01']);
  assert.deepEqual(iso('lastMonth', '2026-01-01T00:00:00Z'), ['2025-12-01', '2026-01-01']);
  assert.deepEqual(iso('quarter', '2026-12-29T12:00:00Z'), ['2026-10-01', '2027-01-01']);
  assert.deepEqual(iso('lastQuarter', '2026-02-10T00:00:00Z'), ['2025-10-01', '2026-01-01']);
  assert.deepEqual(iso('year', '2026-02-10T00:00:00Z'), ['2026-01-01', '2027-01-01']);
  assert.deepEqual(iso('lastYear', '2026-02-10T00:00:00Z'), ['2025-01-01', '2026-01-01']);
  assert.equal(parseSalesReportPeriod('constructor'), 'quarter');
  assert.equal(parseSalesReportPeriod('lastYear'), 'lastYear');
});
