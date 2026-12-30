// Unit tests for one invoice paid in several payments
// (src/lib/affiliateInvoiceTotalRule.ts, docs/affiliate-module.md, #4238).
//
// Run: npm run test:unit
//
// Synthetic amounts only.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { differenceRef, invoiceDifference } = await import('../../src/lib/affiliateInvoiceTotalRule.ts');

const part = (amountMinor, over = {}) => ({ customerKey: 'k-1', amountMinor, source: 'INVOICE', transactionCount: null, ...over });
const total = (paidMinor, customerKey = 'k-1') => ({ customerKey, paidMinor });

test('an invoice not recorded yet is new', () => {
  assert.deepEqual(invoiceDifference([], total(2000)), { kind: 'NEW' });
});

test('a grown total is one more payment of the difference; the same total is nothing', () => {
  assert.deepEqual(invoiceDifference([part(2000)], total(5000)), { kind: 'DIFFERENCE', amountMinor: 3000, recordedMinor: 2000 });
  // In instalments: 20, then 35, then 50.
  assert.deepEqual(invoiceDifference([part(2000), part(1500)], total(5000)), { kind: 'DIFFERENCE', amountMinor: 1500, recordedMinor: 3500 });
  assert.deepEqual(invoiceDifference([part(2000), part(3000)], total(5000)), { kind: 'SAME' });
});

test('a smaller total says what was given back; one typed by hand is for a person to judge', () => {
  assert.deepEqual(invoiceDifference([part(2000), part(3000)], total(2000)), { kind: 'DECREASED', recordedMinor: 5000, refundMinor: 3000 });
  assert.deepEqual(invoiceDifference([part(2000), part(3000, { source: 'MANUAL' })], total(2000)), { kind: 'DECREASED', recordedMinor: 5000, refundMinor: null });
});

test('after a refund, what was paid and what is left of it are both nothing new (#3475)', () => {
  const refunded = [part(6000, { refundedMinor: 4000 }), part(4000)];
  assert.deepEqual(invoiceDifference(refunded, total(10000)), { kind: 'SAME' });
  assert.deepEqual(invoiceDifference(refunded, total(6000)), { kind: 'SAME' });
  assert.deepEqual(invoiceDifference(refunded, total(12000)), { kind: 'DIFFERENCE', amountMinor: 2000, recordedMinor: 10000 });
  assert.deepEqual(invoiceDifference(refunded, total(5000)), { kind: 'DECREASED', recordedMinor: 10000, refundMinor: 1000 });
});

test('another customer\'s invoice and one typed by transaction count add nothing', () => {
  assert.deepEqual(invoiceDifference([part(2000)], total(5000, 'k-2')), { kind: 'SAME' });
  assert.deepEqual(invoiceDifference([part(2000, { source: 'MANUAL', transactionCount: 100 })], total(5000)), { kind: 'SAME' });
  // Typed by hand as an amount: that is what was paid.
  assert.equal(invoiceDifference([part(2000, { source: 'MANUAL' })], total(5000)).kind, 'DIFFERENCE');
  // An invoice's own count is a note beside the paid amount.
  assert.equal(invoiceDifference([part(2000, { transactionCount: 100 })], total(5000)).kind, 'DIFFERENCE');
});

test('a later payment\'s reference names the invoice and fits the column', () => {
  assert.equal(differenceRef('INV-1', 2, 120), 'INV-1#2');
  const long = differenceRef('X'.repeat(120), 12, 120);
  assert.equal(long.length, 120);
  assert.ok(long.endsWith('#12'));
});
