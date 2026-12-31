// The unified affiliate data import's rules (src/lib/affiliateDataImportRule.ts, #4080).
// SYNTHETIC values only.
//
// Run: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));
const { partnerTotals, sheetKindOf, readDataSheet, checkDataSet, invoiceTreatment, parseDay, pricedTransactionCount, recordedCountDiffers } = await import('../../src/lib/affiliateDataImportRule.ts');
const { listPriceMinor } = await import('../../src/lib/affiliatePriceListRule.ts');

const NOW = new Date('2026-12-09T12:00:00Z');
const table = (header, ...rows) => ({ header, rows: rows.map((values, i) => ({ row: i + 1, values })), delimiter: ',' });
const codes = (r) => r.issues.map((i) => `${i.row}:${i.subject}:${i.code}`);
const NONE = { partners: new Set(), customerPartner: new Map(), invoices: new Set() };

test('a sheet is known by its columns, not its name', () => {
  assert.equal(sheetKindOf(['partner_code', 'name', 'email']), 'partners');
  assert.equal(sheetKindOf(['Customer_No', 'partner_code', 'customer_name']), 'customers');
  assert.equal(sheetKindOf(['invoice_no', 'customer_no', 'invoice_date', 'paid_amount', 'partner_code']), 'invoices');
  assert.equal(sheetKindOf(['partner_code', 'customer_no', 'invoice_no', 'commission_amount', 'status']), 'commissions');
  assert.equal(sheetKindOf(['payout_ref', 'partner_code', 'amount', 'paid_on']), 'payouts');
  assert.equal(sheetKindOf(['sheet', 'column', 'EN']), null);
});

test('days read in both shapes; impossible ones do not', () => {
  assert.equal(parseDay('2026-05-31').toISOString(), '2026-05-31T00:00:00.000Z');
  assert.equal(parseDay('1.6.2026').toISOString(), '2026-06-01T00:00:00.000Z');
  assert.equal(parseDay('31.02.2026'), null);
});

test('rows read, blank lines are not data, bad cells are row issues', () => {
  const inv = readDataSheet(
    'invoices',
    table(
      ['invoice_no', 'customer_no', 'invoice_date', 'paid_amount', 'paid_on', 'payment_status', 'transaction_count'],
      ['RE-1', 'K-1', '2026-05-02', '32,96', '2026-05-03', 'PAID', '100'],
      ['', '', '', '', '', '', ''],
      ['RE-2', 'K-1', '2026-07-01', '0', '', 'OPEN', ''],
      ['RE-3', 'K-1', '2027-01-01', 'x', '', 'LATER', '1.5'],
    ),
    NOW,
  );
  assert.equal(inv.rows.length, 2);
  assert.deepEqual(
    inv.rows.map((r) => [r.ref, r.paidMinor, r.paid, r.paidAt.toISOString().slice(0, 10), r.transactionCount]),
    [
      ['RE-1', 3296, true, '2026-05-03', 100],
      ['RE-2', 0, false, '2026-07-01', null],
    ],
  );
  assert.deepEqual(codes(inv), ['4:invoice_date:future_date', '4:paid_amount:invalid_amount', '4:transaction_count:invalid_count', '4:payment_status:invalid_status']);

  const partners = readDataSheet(
    'partners',
    table(['partner_code', 'name', 'status', 'ended_on', 'special_from', 'special_percent', 'special_until', 'after_counter'], ['acme', 'Acme', 'ENDED', '', '', '', '', ''], ['beta', 'Beta', '', '', '2025-01-01', '25', '2026-11-30', 'RESTART']),
    NOW,
  );
  assert.deepEqual(codes(partners), ['1:ended_on:ended_without_date']);
  assert.deepEqual(partners.rows[0].termPeriods.map((p) => `${p.effectiveFrom}:${p.kind}:${p.counter}`), ['2025-01-01:SPECIAL:CONTINUE', '2026-12-01:STANDARD:RESTART']);
});

const SET = () => ({
  partners: [{ row: 1, code: 'acme', name: 'Acme', email: null, status: 'ACTIVE', endedOn: null, termPeriods: [] }],
  customers: [{ row: 1, ref: 'K-1', name: 'Shop', partnerCode: 'acme', registeredOn: null, cancelledOn: null }],
  invoices: [
    { row: 1, ref: 'RE-1', customerRef: 'K-1', invoiceDate: new Date('2026-05-02'), paidAt: new Date('2026-05-03'), transactionCount: 100, grossMinor: 3296, paidMinor: 3296, paid: true, refunded: false, reverseCharge: null },
    { row: 2, ref: 'RE-2', customerRef: 'K-1', invoiceDate: new Date('2026-06-02'), paidAt: new Date('2026-06-03'), transactionCount: 100, grossMinor: 3296, paidMinor: 3296, paid: true, refunded: false, reverseCharge: null },
  ],
  commissions: [{ row: 1, partnerCode: 'acme', customerRef: 'K-1', invoiceRef: 'RE-1', amountMinor: 5000, status: 'PAID', payoutRef: 'PO-1' }],
  payouts: [{ row: 1, ref: 'PO-1', partnerCode: 'acme', amountMinor: 5000, paidAt: new Date('2026-05-20'), bankReference: null }],
});

test('a consistent set has no issues', () => {
  assert.deepEqual(checkDataSet(SET(), NONE), []);
});

test('the cross-checks name each broken link', () => {
  const s = SET();
  s.customers.push({ row: 2, ref: 'K-2', name: null, partnerCode: 'nobody', registeredOn: null, cancelledOn: null });
  s.invoices.push({ ...s.invoices[0], row: 3, ref: 'RE-3', customerRef: 'K-9' });
  s.commissions.push({ row: 2, partnerCode: 'acme', customerRef: 'K-1', invoiceRef: 'RE-404', amountMinor: 100, status: 'APPROVED', payoutRef: null });
  s.commissions.push({ row: 3, partnerCode: 'acme', customerRef: 'K-1', invoiceRef: 'RE-2', amountMinor: 100, status: 'PAID', payoutRef: null });
  s.payouts[0].amountMinor = 4999;
  const issues = checkDataSet(s, NONE).map((i) => `${i.sheet}:${i.row}:${i.code}`);
  assert.deepEqual(issues.sort(), [
    'commissions:2:unknown_invoice',
    'commissions:3:paid_without_payout',
    'customers:2:unknown_partner',
    'invoices:3:unknown_customer',
    'payouts:1:payout_sum',
  ]);
});

test('a customer cannot move to another partner; a repeat delivery is clean', () => {
  const known = { partners: new Set(['acme', 'other']), customerPartner: new Map([['k-1', 'other']]), invoices: new Set() };
  assert.ok(checkDataSet(SET(), known).some((i) => i.code === 'customer_other_partner'));
  const again = { partners: new Set(['acme']), customerPartner: new Map([['k-1', 'acme']]), invoices: new Set(['re-1', 're-2']) };
  assert.deepEqual(checkDataSet(SET(), again), []);
  const half = { ...again, invoices: new Set(['re-2']) };
  const s = SET();
  s.commissions.push({ row: 2, partnerCode: 'acme', customerRef: 'K-1', invoiceRef: 'RE-2', amountMinor: 0, status: 'PAID', payoutRef: 'PO-1' });
  assert.ok(checkDataSet(s, half).some((i) => i.code === 'payout_partly_recorded'));
});

test('invoice treatment: recorded, not paid, history, calculated', () => {
  const [inv1, inv2] = SET().invoices;
  const cutoff = new Date('2026-05-31T23:59:59.999Z');
  const taken = (inv, opts) => invoiceTreatment(inv, { recorded: [], hasCommission: false, cutoff, ...opts });
  assert.equal(taken({ ...inv1, paid: false }).treatment, 'NOT_PAID');
  assert.equal(taken(inv1).treatment, 'HISTORIC');
  assert.equal(taken(inv2).treatment, 'CALCULATED');
  assert.equal(taken(inv2, { hasCommission: true }).treatment, 'HISTORIC');
  assert.equal(taken(inv1, { cutoff: null }).treatment, 'CALCULATED');

  // Already recorded (#4238): only the difference to the recorded total is new.
  const recorded = (inv, amountMinor) => [{ customerKey: inv.customerRef.toLowerCase(), amountMinor, source: 'INVOICE', transactionCount: null }];
  assert.deepEqual(taken(inv1, { recorded: recorded(inv1, inv1.paidMinor), hasCommission: true }), { treatment: 'UNCHANGED', differenceMinor: null });
  assert.deepEqual(taken(inv2, { recorded: recorded(inv2, inv2.paidMinor - 700) }), { treatment: 'DIFFERENCE', differenceMinor: 700 });
  // The commission row belongs to the recorded payment, not to the difference.
  assert.equal(taken(inv2, { recorded: recorded(inv2, inv2.paidMinor - 700), hasCommission: true }).treatment, 'DIFFERENCE');
  assert.deepEqual(taken(inv1, { recorded: recorded(inv1, inv1.paidMinor - 700) }), { treatment: 'HISTORIC_DIFFERENCE', differenceMinor: 700 });
  // Money given back (#3475): a smaller total, or REFUNDED for all that is left.
  assert.deepEqual(taken(inv2, { recorded: recorded(inv2, inv2.paidMinor + 700) }), { treatment: 'REFUND', differenceMinor: 700 });
  const refunded = { ...inv2, paid: false, refunded: true };
  assert.deepEqual(taken(refunded, { recorded: recorded(inv2, 5_000) }), { treatment: 'REFUND', differenceMinor: 5_000 });
  assert.equal(taken(refunded, { recorded: [{ ...recorded(inv2, 5_000)[0], refundedMinor: 5_000 }] }).treatment, 'UNCHANGED');
  assert.equal(taken(refunded, { recorded: [{ ...recorded(inv2, 5_000)[0], customerKey: 'k-9' }] }).treatment, 'UNCHANGED');
  assert.equal(taken(refunded, {}).treatment, 'NOT_PAID');
  // Typed by hand: a person decides whether it was a refund or a typo.
  assert.equal(taken(inv2, { recorded: [{ ...recorded(inv2, inv2.paidMinor + 700)[0], source: 'MANUAL' }] }).treatment, 'DECREASED');
  assert.equal(taken({ ...inv2, paid: false }, { recorded: recorded(inv2, inv2.paidMinor + 700) }).treatment, 'UNCHANGED');
});

test('a repeated commission row must match what is stored (no second payout)', () => {
  const known = (commission) => ({ partners: new Set(['acme']), customerPartner: new Map([['k-1', 'acme']]), invoices: new Set(['re-1', 're-2']), commissionOf: new Map([['re-1', commission]]) });
  assert.deepEqual(checkDataSet(SET(), known({ amountMinor: 5000, status: 'PAID', paid: true })), []);
  // Stored APPROVED (unpaid), the file now says PAID with a payout: a conflict, never a silent skip.
  assert.ok(checkDataSet(SET(), known({ amountMinor: 5000, status: 'APPROVED', paid: false })).some((i) => i.code === 'commission_differs'));
  assert.ok(checkDataSet(SET(), known({ amountMinor: 4000, status: 'PAID', paid: true })).some((i) => i.code === 'commission_differs'));
  assert.ok(checkDataSet(SET(), known(null)).some((i) => i.code === 'commission_differs'));
  // A refund reduced it here (#3475): the file still carrying the amount from before is no difference.
  const refunded = { amountMinor: 1000, status: 'PAID', paid: true };
  assert.ok(checkDataSet(SET(), known(refunded)).some((i) => i.code === 'commission_differs'));
  assert.ok(!checkDataSet(SET(), known({ ...refunded, beforeRefund: 5000 })).some((i) => i.code === 'commission_differs'));
});

test('no new customer after a partnership ended', () => {
  const s = SET();
  s.partners[0] = { ...s.partners[0], status: 'TERMINATED', endedOn: new Date('2026-05-01') };
  assert.ok(checkDataSet(s, NONE).some((i) => i.code === 'customer_after_end'));
  const known = { ...NONE, partners: new Set(['acme']), partnerEnd: new Map([['acme', new Date('2027-01-01')]]) };
  assert.ok(!checkDataSet({ ...SET(), partners: [] }, known).some((i) => i.code === 'customer_after_end'));
});

test('keys keep their inner spaces; a percent-formatted cell is refused', () => {
  const inv = readDataSheet('invoices', table(['invoice_no', 'customer_no', 'invoice_date', 'paid_amount'], ['INV  1', ' K 1 ', '2026-05-02', '10']), NOW);
  assert.equal(inv.rows[0].ref, 'INV  1');
  assert.equal(inv.rows[0].customerRef, 'K 1');
  const p = readDataSheet('partners', table(['partner_code', 'name', 'special_from', 'special_percent'], ['acme', 'Acme', '2025-01-01', '0.25']), NOW);
  assert.deepEqual(codes(p), ['1:special_percent:invalid_terms']);
});

test('a partner code keeps . and @; one with a space is refused (#3550)', () => {
  const p = readDataSheet('partners', table(['partner_code', 'name'], ['ada@example', 'Ada'], ['max.muster', 'Max'], ['old name', 'Old']), NOW);
  assert.deepEqual(codes(p), ['3:partner_code:invalid_code']);
  assert.deepEqual(p.rows.map((r) => r.code), ['ada@example', 'max.muster']);
});

test('totals per partner: paid and still owed, codes compared like the database does', () => {
  const partners = [{ code: 'Acme-1', name: 'Acme' }];
  const c = (partnerCode, amountMinor, status) => ({ partnerCode, amountMinor, status });
  assert.deepEqual(partnerTotals({ partners, commissions: [c('zeta', 100, 'APPROVED'), c('acme-1', 300, 'PAID'), c('ACME-1', 200, 'APPROVED'), c('Acme-1', 50, 'PAID')] }), [
    { code: 'Acme-1', name: 'Acme', paidMinor: 350, openMinor: 200 },
    { code: 'zeta', name: null, paidMinor: 0, openMinor: 100 },
  ]);
  assert.deepEqual(partnerTotals({ partners, commissions: [] }), []);
});

test('free transactions of a partial month are read and priced with the paid ones (#4738)', () => {
  const inv = readDataSheet(
    'invoices',
    table(
      ['invoice_no', 'customer_no', 'invoice_date', 'paid_amount', 'transaction_count', 'free_transaction_count'],
      ['RE-1', 'K-1', '2026-10-01', '49,74', '380', '7'],
      ['RE-2', 'K-1', '2026-11-01', '63,55', '614', ''],
      ['RE-3', 'K-1', '2026-11-02', '10', '', '5'],
      ['RE-4', 'K-1', '2026-11-03', '10', '0', '25'],
      ['RE-5', 'K-1', '2026-11-04', '10', '12', 'viele'],
    ),
    NOW,
  );
  assert.deepEqual(
    inv.rows.map((r) => [r.ref, r.transactionCount, r.freeTransactionCount, pricedTransactionCount(r)]),
    [
      ['RE-1', 380, 7, 387],
      ['RE-2', 614, null, 614],
      ['RE-4', 0, 25, 25],
    ],
  );
  assert.deepEqual(codes(inv), ['3:free_transaction_count:free_without_count', '5:free_transaction_count:invalid_count']);
});

test('the free part can move a first month into the next band (#4738)', () => {
  // A synthetic price list: base 9.90 covers 11, then 0.20 up to 100, 0.05 up to 1000; 19 % VAT.
  const list = { baseFeeMilli: 990000, baseCovers: 11, freeUpTo: 10, vatBps: 1900, reverseChargeAddsVat: true, steps: [{ upTo: 100, unitMilli: 20000 }, { upTo: 1000, unitMilli: 5000 }, { upTo: null, unitMilli: 3300 }] };
  const paidOnly = listPriceMinor(list, pricedTransactionCount({ transactionCount: 380, freeTransactionCount: null }));
  const withFree = listPriceMinor(list, pricedTransactionCount({ transactionCount: 380, freeTransactionCount: 7 }));
  assert.equal(paidOnly.ok && paidOnly.amountMinor, 4962);
  assert.equal(withFree.ok && withFree.amountMinor, 5004);
});

test('a recorded invoice counted differently is flagged, never repriced (#4738)', () => {
  const part = (transactionCount) => [{ customerKey: 'k-1', amountMinor: 4974, source: 'INVOICE', transactionCount }];
  assert.equal(recordedCountDiffers({ transactionCount: 380, freeTransactionCount: 7 }, part(380)), true);
  assert.equal(recordedCountDiffers({ transactionCount: 380, freeTransactionCount: 7 }, part(387)), false);
  assert.equal(recordedCountDiffers({ transactionCount: 380, freeTransactionCount: null }, part(380)), false);
  // Nothing to compare: no stored count, no count in the file, not recorded.
  assert.equal(recordedCountDiffers({ transactionCount: 380, freeTransactionCount: 7 }, part(null)), false);
  assert.equal(recordedCountDiffers({ transactionCount: null, freeTransactionCount: null }, part(380)), false);
  assert.equal(recordedCountDiffers({ transactionCount: 380, freeTransactionCount: 7 }, []), false);
});

test('refund columns: a total and its day, checked against the payment (#4739)', () => {
  const inv = readDataSheet(
    'invoices',
    table(
      ['invoice_no', 'customer_no', 'invoice_date', 'paid_amount', 'paid_on', 'payment_status', 'refunded_amount', 'refunded_on'],
      ['RE-1', 'K-1', '2026-05-01', '11,78', '2026-05-01', 'PAID', '11,78', '2026-06-10'],
      ['RE-2', 'K-1', '2026-05-01', '40', '2026-05-01', 'PAID', '15', '2026-06-10'],
      ['RE-3', 'K-1', '2026-05-01', '0', '2026-05-01', 'REFUNDED', '', '2026-06-10'],
      ['RE-4', 'K-1', '2026-05-01', '40', '2026-05-01', 'PAID', '15', ''],
      ['RE-5', 'K-1', '2026-05-01', '40', '2026-05-01', 'PAID', '', '2026-06-10'],
      ['RE-6', 'K-1', '2026-05-01', '40', '2026-05-01', 'PAID', '50', '2026-06-10'],
      ['RE-7', 'K-1', '2026-05-01', '40', '2026-05-01', 'PAID', '15', '2026-04-30'],
      ['RE-8', 'K-1', '2026-05-01', '40', '2026-05-01', 'PAID', '0', ''],
      ['RE-9', 'K-1', '2026-05-01', '11,78', '2026-05-01', 'REFUNDED', '11,78', '2026-06-10'],
    ),
    NOW,
  );
  assert.deepEqual(
    inv.rows.map((r) => [r.ref, r.paid, r.refunded, r.refundedMinor, r.refundedOn?.toISOString().slice(0, 10) ?? null]),
    [
      ['RE-1', true, false, 1178, '2026-06-10'],
      ['RE-2', true, false, 1500, '2026-06-10'],
      ['RE-3', false, true, null, '2026-06-10'],
      ['RE-8', true, false, null, null],
      // Paid, then all of it given back: recorded and refunded, not skipped.
      ['RE-9', true, false, 1178, '2026-06-10'],
    ],
  );
  assert.deepEqual(codes(inv), [
    '4:refunded_on:required',
    '5:refunded_on:refund_day_without_amount',
    '6:refunded_amount:refund_exceeds_paid',
    '7:refunded_on:refund_before_payment',
  ]);
});

test('a refund total adds only what is new on a recorded invoice (#4739)', () => {
  const base = { ...SET().invoices[1], refundedMinor: null, refundedOn: null };
  const cutoff = new Date('2026-05-31T23:59:59.999Z');
  const taken = (inv, recorded) => invoiceTreatment(inv, { recorded, hasCommission: false, cutoff });
  const part = (refundedMinor = 0) => [{ customerKey: 'k-1', amountMinor: 3296, source: 'INVOICE', transactionCount: null, refundedMinor }];
  // Partial refund, paid_amount unchanged: the refund is the figure, not a smaller total.
  assert.deepEqual(taken({ ...base, refundedMinor: 1000 }, part()), { treatment: 'REFUND', differenceMinor: 1000 });
  // Sent again: nothing new.
  assert.deepEqual(taken({ ...base, refundedMinor: 1000 }, part(1000)), { treatment: 'UNCHANGED', differenceMinor: null });
  // Grown since: only the rest.
  assert.deepEqual(taken({ ...base, refundedMinor: 3296 }, part(1000)), { treatment: 'REFUND', differenceMinor: 2296 });
  // REFUNDED with its total already recorded: not refunded twice.
  assert.equal(taken({ ...base, paid: false, refunded: true, refundedMinor: 3296 }, part(3296)).treatment, 'UNCHANGED');
  // Another customer's invoice is never touched.
  assert.equal(taken({ ...base, refundedMinor: 1000 }, [{ ...part()[0], customerKey: 'k-9' }]).treatment, 'UNCHANGED');
  // A new invoice keeps its treatment; the refund follows its payment.
  assert.equal(taken({ ...base, refundedMinor: 1000 }, []).treatment, 'CALCULATED');
});

test('a recorded invoice given back keeps its history commission row (#4739)', () => {
  const s = SET();
  s.invoices[0] = { ...s.invoices[0], paid: false, refunded: true, paidMinor: 0 };
  const recorded = { partners: new Set(['acme']), customerPartner: new Map([['k-1', 'acme']]), invoices: new Set(['re-1']), commissionOf: new Map([['re-1', { amountMinor: 5000, status: 'PAID', paid: true }]]) };
  assert.ok(!checkDataSet(s, recorded).some((i) => i.code === 'commission_unpaid_invoice'));
  // Never recorded and not paid: still refused.
  assert.ok(checkDataSet(s, NONE).some((i) => i.code === 'commission_unpaid_invoice'));
});

test('customer, commission and payout info columns are read (#4740)', () => {
  const customers = readDataSheet(
    'customers',
    table(
      ['customer_no', 'partner_code', 'free_until', 'country'],
      ['K-1', 'acme', '2027-02-28', 'nl'],
      ['K-2', 'acme', '', ''],
      ['K-3', 'acme', '31.02.2027', 'NLD'],
    ),
    NOW,
  );
  // A free period may end in the future; the country is upper-cased.
  assert.deepEqual(customers.rows.map((c) => [c.ref, c.freeUntil?.toISOString().slice(0, 10) ?? null, c.country]), [
    ['K-1', '2027-02-28', 'NL'],
    ['K-2', null, null],
  ]);
  assert.deepEqual(codes(customers), ['3:free_until:invalid_date', '3:country:invalid_country']);

  const commissions = readDataSheet(
    'commissions',
    table(['partner_code', 'customer_no', 'invoice_no', 'commission_amount', 'status', 'payout_ref', 'calculation_note'], ['acme', 'K-1', 'RE-1', '150', 'PAID', 'PO-1', 'October, 614 transactions'], ['acme', 'K-1', 'RE-2', '50', 'APPROVED', '', 'x'.repeat(301)]),
    NOW,
  );
  assert.equal(commissions.rows[0].note, 'October, 614 transactions');
  assert.deepEqual(codes(commissions), ['2:calculation_note:too_long']);

  const payouts = readDataSheet('payouts', table(['payout_ref', 'partner_code', 'amount', 'paid_on', 'deducted_amount'], ['PO-1', 'acme', '300', '2026-05-31', '50'], ['PO-2', 'acme', '100', '2026-05-31', '']), NOW);
  assert.deepEqual(payouts.rows.map((p) => [p.ref, p.amountMinor, p.deductedMinor]), [
    ['PO-1', 30000, 5000],
    ['PO-2', 10000, 0],
  ]);
});

test('a transfer reduced by a debt adds up with its deduction (#4740)', () => {
  const s = SET();
  s.payouts[0] = { ...s.payouts[0], amountMinor: 4000, deductedMinor: 1000 };
  assert.deepEqual(checkDataSet(s, NONE), []);
  s.payouts[0] = { ...s.payouts[0], amountMinor: 4000, deductedMinor: 0 };
  assert.ok(checkDataSet(s, NONE).some((i) => i.code === 'payout_sum'));
});

test('billing_month (#4864) is read: a month in any spelling, never one not begun; empty = by the day paid', () => {
  const head = ['invoice_no', 'customer_no', 'invoice_date', 'paid_amount', 'billing_month'];
  const inv = readDataSheet(
    'invoices',
    table(head, ['R1', 'K1', '2026-11-05', '10', '2026-10'], ['R2', 'K1', '2026-11-05', '10', '10.2026'], ['R3', 'K1', '2026-11-05', '10', ''], ['R4', 'K1', '2026-11-05', '10', 'Oktober'], ['R5', 'K1', '2026-11-05', '10', '2027-01']),
    NOW,
  );
  assert.deepEqual(codes(inv), ['4:billing_month:invalid_date', '5:billing_month:future_date']);
  const oct = new Date('2026-10-01T00:00:00Z').toISOString();
  assert.deepEqual(inv.rows.slice(0, 3).map((r) => r.servicePeriod?.toISOString() ?? null), [oct, oct, null]);
});
