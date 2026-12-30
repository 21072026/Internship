// Unit tests for what a refund does to a commission
// (src/lib/affiliateRefundRule.ts, docs/affiliate-module.md § Refunds, #3475).
//
// Run: npm run test:unit
//
// Synthetic amounts only.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { allocateRefund, allocateSettlement, defaultRefundRef, payoutDeduction, refundableMinor, refundedShare, refundOutcome, requestOpenAfter, uncoveredDebt } = await import('../../src/lib/affiliateRefundRule.ts');

const commission = (status, amountMinor, grossAmountMinor = null) => ({ status, amountMinor, grossAmountMinor });
const facts = (over = {}) => ({ paymentMinor: 10_000, refunds: [], commission: commission('PENDING', 1_000), ...over });
const refund = (amountMinor, keepCommission = false) => ({ amountMinor, keepCommission });
const earlier = (amountMinor, effect, commissionMinor = 0) => ({ amountMinor, effect, commissionMinor });

test('the refunded share is rounded half up, the whole is all of it, and large amounts stay exact', () => {
  assert.equal(refundedShare(1_000, 4_000, 10_000), 400);
  assert.equal(refundedShare(5, 1, 2), 3);
  assert.equal(refundedShare(999, 10_000, 10_000), 999);
  assert.equal(refundedShare(999, 0, 10_000), 0);
  assert.equal(refundedShare(2_147_483_647, 2_147_483_646, 2_147_483_647), 2_147_483_646);
});

test('an unpaid commission goes down by the refunded share, one-off and percent alike', () => {
  for (const status of ['PENDING', 'APPROVED']) {
    assert.deepEqual(refundOutcome(facts({ commission: commission(status, 1_500) }), refund(4_000)), {
      effect: 'REDUCED',
      commissionMinor: 600,
      commission: { amountMinor: 900, grossAmountMinor: 1_500, cancelled: false },
    });
  }
});

test('many small refunds take exactly what one big refund takes', () => {
  // 1001 over thirds: refund by refund, rounding alone would drift.
  let row = commission('APPROVED', 1_001);
  const refunds = [];
  for (const amount of [3_333, 3_333]) {
    const o = refundOutcome({ paymentMinor: 10_000, refunds, commission: row }, refund(amount));
    row = { status: 'APPROVED', ...o.commission };
    refunds.push(earlier(amount, o.effect, o.commissionMinor));
  }
  const once = refundOutcome({ paymentMinor: 10_000, refunds: [], commission: commission('APPROVED', 1_001) }, refund(6_666));
  assert.equal(row.amountMinor, once.commission.amountMinor);
  assert.equal(refunds[0].commissionMinor + refunds[1].commissionMinor, once.commissionMinor);
  // The rest cancels what is left and keeps saying how much that was.
  const last = refundOutcome({ paymentMinor: 10_000, refunds, commission: row }, refund(3_334));
  assert.equal(last.commission.cancelled, true);
  assert.equal(last.commissionMinor, row.amountMinor);
});

test('a paid commission stays; the partner owes the share', () => {
  const first = refundOutcome(facts({ commission: commission('PAID', 1_001) }), refund(3_333));
  assert.deepEqual(first, { effect: 'CLAWBACK', commissionMinor: 334, commission: null });
  const rest = refundOutcome(facts({ commission: commission('PAID', 1_001), refunds: [earlier(3_333, 'CLAWBACK', 334)] }), refund(6_667));
  assert.equal(first.commissionMinor + rest.commissionMinor, 1_001);
});

test('a commission reduced before it was paid is owed in full once the rest is refunded', () => {
  const o = refundOutcome(facts({ commission: commission('PAID', 600, 1_000), refunds: [earlier(4_000, 'REDUCED', 400)] }), refund(6_000));
  assert.deepEqual(o, { effect: 'CLAWBACK', commissionMinor: 600, commission: null });
});

test('the exception leaves the commission, and what was kept does not count later', () => {
  assert.deepEqual(refundOutcome(facts(), refund(10_000, true)), { effect: 'KEPT', commissionMinor: 0, commission: null });
  const o = refundOutcome(facts({ refunds: [earlier(4_000, 'KEPT')] }), refund(6_000));
  assert.equal(o.commission.amountMinor, 400);
  assert.equal(o.commission.cancelled, false);
});

test('no commission, or a rejected one: only the refund is recorded', () => {
  for (const c of [null, commission('REJECTED', 1_000)]) {
    assert.deepEqual(refundOutcome(facts({ commission: c }), refund(4_000)), { effect: 'REDUCED', commissionMinor: 0, commission: null });
  }
});

test('what is left to refund counts every refund, the kept ones too', () => {
  assert.equal(refundableMinor(10_000, [earlier(4_000, 'KEPT'), earlier(1_000, 'REDUCED')]), 5_000);
  assert.equal(refundableMinor(10_000, [earlier(10_000, 'REDUCED')]), 0);
});

test('a payout deducts the debt up to its own sum; a given amount within that is taken as given', () => {
  assert.equal(payoutDeduction(1_000, 300, null), 300);
  assert.equal(payoutDeduction(1_000, 3_000, null), 1_000);
  assert.equal(payoutDeduction(1_000, 300, 0), 0);
  assert.equal(payoutDeduction(1_000, 300, 301), null);
  assert.equal(payoutDeduction(1_000, 3_000, 1_001), null);
  assert.equal(payoutDeduction(1_000, 300, -1), null);
  assert.equal(payoutDeduction(1_000, 300, 1.5), null);
});

test('a settlement goes to the oldest debts first and never beyond one', () => {
  const debts = [{ id: 'a', openMinor: 300 }, { id: 'b', openMinor: 500 }];
  assert.deepEqual(allocateSettlement(debts, 400), [{ id: 'a', amountMinor: 300 }, { id: 'b', amountMinor: 100 }]);
  assert.deepEqual(allocateSettlement(debts, 0), []);
});

test('a refund on an invoice paid in parts takes each its share, to the cent', () => {
  const parts = [{ id: 'a', leftMinor: 2_000 }, { id: 'b', leftMinor: 1_500 }, { id: 'c', leftMinor: 1_500 }];
  assert.deepEqual(allocateRefund(parts, 2_000), [{ id: 'a', amountMinor: 800 }, { id: 'b', amountMinor: 600 }, { id: 'c', amountMinor: 600 }]);
  assert.deepEqual(allocateRefund(parts, 5_000).map((p) => p.amountMinor), [2_000, 1_500, 1_500]);
  // Whatever the amount: all of it, and no part beyond what it has left.
  for (let amount = 1; amount <= 10; amount++) {
    const small = [{ id: 'a', leftMinor: 3 }, { id: 'b', leftMinor: 0 }, { id: 'c', leftMinor: 7 }];
    const out = allocateRefund(small, amount);
    assert.equal(out.reduce((sum, p) => sum + p.amountMinor, 0), amount);
    for (const p of out) assert.ok(p.amountMinor > 0 && p.amountMinor <= small.find((x) => x.id === p.id).leftMinor, `${amount} ${p.id}`);
  }
});

test('a refund without a reference is named after its payment and day, within the column', () => {
  assert.equal(defaultRefundRef('INV-1', '2026-12-30', 120), 'INV-1#R-2026-12-30');
  assert.equal(defaultRefundRef('x'.repeat(120), '2026-12-30', 120).length, 120);
});

test('a repayment request follows what is still owed', () => {
  assert.equal(requestOpenAfter(1_000, 400, 600), 600); // repaid in part
  assert.equal(requestOpenAfter(1_000, 1_000, 0), 0);
  // 5 of 30 asked for, the other 25 deducted by a payout: the 5 are still asked for.
  assert.equal(requestOpenAfter(500, 0, 500), 500);
  // Deducted or written off beyond what was not asked for: less is left to ask for.
  assert.equal(requestOpenAfter(1_000, 0, 300), 300);
  // Repaid what was asked for, while other debt stays open.
  assert.equal(requestOpenAfter(500, 500, 2_000), 0);
});

test("an ended partner is asked only for what its approved commissions and an open request do not cover", () => {
  assert.equal(uncoveredDebt(3_000, 0, 0), 3_000);
  assert.equal(uncoveredDebt(3_000, 2_500, 0), 500);
  assert.equal(uncoveredDebt(3_000, 2_500, 500), 0);
  assert.equal(uncoveredDebt(1_000, 2_500, 0), 0);
});
