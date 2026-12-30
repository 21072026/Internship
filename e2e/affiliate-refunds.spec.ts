import crypto from 'node:crypto';
import { test, expect, type APIRequestContext } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInViaApi, signInAndSettle, gotoSettled, MARKETING_HOST, asHost } from './helpers/auth';
import { prisma as appPrisma } from '../src/lib/prisma';
import { AffiliateWriteError, changePartnerState, createPayout, driftReport, recordAffiliatePayment, resyncPartnerCommissions, transitionCommissions } from '../src/lib/affiliatePaymentWriter';
import { recordRepayment, requestRepayment, withdrawRepaymentRequest, writeOffDebt } from '../src/lib/affiliateRepaymentWriter';
import { recordAffiliateRefund } from '../src/lib/affiliateRefundWriter';

/**
 * Refunds against a real MySQL and the admin's screens (docs/affiliate-module.md
 * § Refunds, #3475). The shares are pinned by scripts/test/affiliate-refund-rule.test.mjs;
 * here: what is written, that a repeat writes nothing, that a payout deducts the
 * debt and carries the rest over, and that the reconciliation leaves a refund alone.
 *
 * SYNTHETIC ONLY: throwaway MARKETING organisations, invented codes and amounts.
 */

const PW = 'AffRefund123!';
const host = asHost(MARKETING_HOST);
const PLAN = {
  currency: 'EUR',
  tiers: [{ upToMinor: 100_000, commissionMinor: 2_500 }],
  topCommissionMinor: 5_000,
  percentBps: 1_000,
  switchAtCustomer: null,
  boundaryCustomer: 'PERCENT',
  windowMonths: null,
  payoutDays: 7,
  afterNotice: 'RUN_OUT',
};
const d = (iso: string) => new Date(iso);
let orgId = '';
let otherOrgId = '';
let partnerId = '';
let adminEmail = '';
let partnerEmail = '';
let actorId = '';
const contexts: APIRequestContext[] = [];

const pay = async (ref: string, partner = partnerId) =>
  (await recordAffiliatePayment({ orgId, partnerId: partner, customerExternalRef: `C-${ref}`, amountMinor: 10_000, currency: 'EUR', receivedAt: d('2026-03-01T10:00:00Z'), externalPaymentRef: ref, source: 'MANUAL' })).paymentId;
const refund = (paymentId: string, amountMinor: number, ref: string, over: Partial<Parameters<typeof recordAffiliateRefund>[0]> = {}) =>
  recordAffiliateRefund({ orgId, paymentId, amountMinor, refundedAt: d('2026-03-10T00:00:00Z'), externalRefundRef: ref, source: 'MANUAL', enteredById: actorId, ...over });
const commissionOf = (paymentId: string) => prisma.affiliateCommission.findUniqueOrThrow({ where: { paymentId } });
const approve = async (paymentId: string) => {
  const { id } = await commissionOf(paymentId);
  expect((await transitionCommissions(orgId, [id], 'APPROVE', actorId)).moved).toBe(1);
  return id;
};
const payOut = (ids: string[], partner = partnerId, deductedMinor?: number) => createPayout(orgId, { partnerId: partner, commissionIds: ids, paidAt: d('2026-03-20T00:00:00Z'), deductedMinor }, actorId);
const newPartner = async (code: string) => (await prisma.affiliatePartner.create({ data: { orgId, code, displayName: `Partner ${code}` } })).id;

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'ACCEPTED';
  } catch (e) {
    if (e instanceof AffiliateWriteError) return e.code;
    throw e;
  }
}

test.beforeAll(async () => {
  const stamp = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  orgId = (await prisma.organization.create({ data: { name: `Acme Sales ${stamp}`, slug: `aff-ref-${stamp}`, vertical: 'MARKETING' } })).id;
  otherOrgId = (await prisma.organization.create({ data: { name: `Beta Sales ${stamp}`, slug: `aff-ref-b-${stamp}`, vertical: 'MARKETING' } })).id;
  adminEmail = uniqueEmail('aff-ref-admin');
  partnerEmail = uniqueEmail('aff-ref-partner');
  actorId = (await seedUser(adminEmail, PW, 'ADMIN', 'Refund Admin', { orgId })).id;
  await prisma.affiliateProgramSettings.create({ data: { orgId, plan: PLAN, planVersion: 1, planEffectiveAt: new Date() } });
  partnerId = await newPartner('ref-1');
});

test.afterAll(async () => {
  for (const ctx of contexts) await ctx.dispose();
  if (orgId) {
    const where = { orgId };
    await prisma.affiliateClawbackSettlement.deleteMany({ where });
    await prisma.affiliateRepayment.deleteMany({ where });
    await prisma.affiliateRepaymentRequest.deleteMany({ where });
    await prisma.affiliateClawback.deleteMany({ where });
    await prisma.affiliateRefund.deleteMany({ where });
    await prisma.affiliateCommission.deleteMany({ where });
    await prisma.affiliatePayout.deleteMany({ where });
    await prisma.affiliatePayment.deleteMany({ where });
    await prisma.affiliateCustomer.deleteMany({ where });
    await prisma.affiliatePartner.deleteMany({ where });
    await prisma.affiliateProgramSettings.deleteMany({ where });
    await prisma.auditLog.deleteMany({ where });
  }
  for (const e of [adminEmail, partnerEmail]) if (e) await cleanupByEmail(e);
  await prisma.organization.deleteMany({ where: { id: { in: [orgId, otherOrgId].filter(Boolean) } } }).catch(() => {});
  await prisma.$disconnect();
  await appPrisma.$disconnect();
});

test('an unpaid commission is reduced by the refunded share, then cancelled; the same refund is written once', async () => {
  const p = await pay('UNPAID-1');
  expect(await refund(p, 4_000, 'CN-1')).toMatchObject({ effect: 'REDUCED', commissionMinor: 1_000, cancelled: false });
  expect(await commissionOf(p)).toMatchObject({ status: 'PENDING', amountMinor: 1_500, grossAmountMinor: 2_500 });

  // Idempotent by reference, compared as the database does; nothing else is written.
  expect(await codeOf(refund(p, 4_000, ' cn-1 '))).toBe('duplicate_refund');
  expect(await codeOf(refund(p, 6_001, 'CN-2'))).toBe('refund_exceeds_payment');
  expect(await codeOf(refund(p, 100, 'CN-3', { refundedAt: d('2026-02-28T00:00:00Z') }))).toBe('refund_before_payment');
  expect(await prisma.affiliateRefund.count({ where: { paymentId: p } })).toBe(1);

  // Neither a reconciliation nor the drift report undoes it, approved or not.
  await resyncPartnerCommissions(orgId, partnerId);
  expect((await commissionOf(p)).amountMinor).toBe(1_500);
  await approve(p);
  expect(await driftReport(orgId)).toEqual([]);

  // The rest cancels it, although it was approved; and it stays cancelled.
  expect(await refund(p, 6_000, 'CN-4')).toMatchObject({ effect: 'REDUCED', cancelled: true });
  await resyncPartnerCommissions(orgId, partnerId);
  expect((await commissionOf(p)).status).toBe('REJECTED');
  expect(await driftReport(orgId)).toEqual([]);
  expect(await prisma.affiliateClawback.count({ where: { orgId } })).toBe(0);
  expect(await prisma.auditLog.count({ where: { orgId, action: 'affiliate.refund.record', targetId: p } })).toBe(2);
});

test('a paid commission stays frozen; the debt is deducted and the rest carries over', async () => {
  const partner = await newPartner('ref-2');
  const [a, b, c] = [await pay('PAID-1', partner), await pay('PAID-2', partner), await pay('PAID-3', partner)];
  await payOut([await approve(a), await approve(b)], partner);

  expect(await refund(a, 10_000, 'CN-A')).toMatchObject({ effect: 'CLAWBACK', commissionMinor: 2_500 });
  expect(await refund(b, 4_000, 'CN-B')).toMatchObject({ effect: 'CLAWBACK', commissionMinor: 1_000 });
  expect(await commissionOf(a)).toMatchObject({ status: 'PAID', amountMinor: 2_500, grossAmountMinor: null });
  expect((await driftReport(orgId)).filter((x) => x.partnerId === partner)).toEqual([]);

  // 35.00 owed, 25.00 approved: nothing is transferred, 10.00 stays open.
  const third = await approve(c);
  expect(await codeOf(payOut([third], partner, 2_501))).toBe('payout_mismatch');
  expect(await payOut([third], partner)).toMatchObject({ amountMinor: 0, deductedMinor: 2_500 });
  expect((await commissionOf(c)).status).toBe('PAID');
  const open = () => prisma.affiliateClawback.findMany({ where: { orgId, partnerId: partner }, orderBy: { createdAt: 'asc' }, select: { amountMinor: true, openMinor: true } });
  expect(await open()).toEqual([{ amountMinor: 2_500, openMinor: 0 }, { amountMinor: 1_000, openMinor: 1_000 }]);

  // The next payout transfers the difference; a transfer already made without the deduction is recorded as made.
  const e = await approve(await pay('PAID-4', partner));
  expect(await payOut([e], partner, 0)).toMatchObject({ amountMinor: 2_500, deductedMinor: 0 });
  const f = await approve(await pay('PAID-5', partner));
  expect(await payOut([f], partner)).toMatchObject({ amountMinor: 1_500, deductedMinor: 1_000 });
  expect((await open()).map((x) => x.openMinor)).toEqual([0, 0]);
  const settled = await prisma.affiliateClawbackSettlement.aggregate({ where: { orgId, clawback: { partnerId: partner } }, _sum: { amountMinor: true } });
  expect(settled._sum.amountMinor).toBe(3_500);
});

test('two refunds at once never take more than the payment', async () => {
  const p = await pay('RACE-1');
  const codes = await Promise.all([codeOf(refund(p, 6_000, 'R-1')), codeOf(refund(p, 6_000, 'R-2')), codeOf(refund(p, 6_000, 'R-1'))]);
  expect(codes.filter((x) => x === 'ACCEPTED')).toHaveLength(1);
  expect((await commissionOf(p)).amountMinor).toBe(1_000);
});

test('the exception needs a reason and leaves the commission; another organisation finds nothing', async () => {
  const p = await pay('KEPT-1');
  expect(await codeOf(refund(p, 10_000, 'K-1', { keepCommission: true, reason: '  ' }))).toBe('reason_required');
  expect(await refund(p, 10_000, 'K-1', { keepCommission: true, reason: 'Goodwill' })).toMatchObject({ effect: 'KEPT', commissionMinor: 0 });
  expect(await commissionOf(p)).toMatchObject({ status: 'PENDING', amountMinor: 2_500 });
  const audit = await prisma.auditLog.findFirstOrThrow({ where: { orgId, action: 'affiliate.refund.record', targetId: p } });
  expect(JSON.parse(audit.detail ?? '{}')).toMatchObject({ effect: 'KEPT', reason: 'Goodwill' });

  expect(await codeOf(refund(p, 100, 'X-1', { orgId: otherOrgId }))).toBe('payment_not_found');
  expect(await prisma.affiliateRefund.count({ where: { orgId: otherOrgId } })).toBe(0);
});

test('the admin records a refund on the payment and the payout shows the deduction; the partner sees it', async ({ page, playwright, baseURL }) => {
  const partner = await newPartner('ref-ui');
  await seedUser(partnerEmail, PW, 'AFFILIATE', 'Refund Partner', { orgId });
  const user = await prisma.user.findFirstOrThrow({ where: { email: partnerEmail, orgId }, select: { id: true } });
  await prisma.affiliatePartner.update({ where: { id: partner }, data: { userId: user.id } });
  const first = await pay('UI-1', partner);
  await payOut([await approve(first)], partner);
  const second = await approve(await pay('UI-2', partner));

  await page.context().setExtraHTTPHeaders(host);
  await signInAndSettle(page, adminEmail, PW, '/admin');
  await gotoSettled(page, '/admin/affiliates/payments?q=UI-1');
  await page.getByTestId('affiliate-refund-open').click();
  await expect(page.getByTestId('affiliate-refund-effect')).toContainText('25');
  await page.getByTestId('affiliate-refund-amount').fill('40');
  await expect(page.getByTestId('affiliate-refund-effect')).toContainText('10');
  // The exception asks for its reason before it can be saved.
  await page.getByTestId('affiliate-refund-keep').check();
  await expect(page.getByTestId('confirm-dialog-confirm')).toBeDisabled();
  await page.getByTestId('affiliate-refund-keep').uncheck();
  await page.getByTestId('confirm-dialog-confirm').click();
  await expect(page.getByTestId('affiliate-payment-refund')).toContainText('40');
  await expect(page.getByTestId('affiliate-commission-refund-note')).toContainText('10');

  await gotoSettled(page, '/admin/affiliates');
  await expect(page.getByTestId('affiliate-overview-open-debt')).toContainText('10');

  // The payout is offered with the deduction, and recorded as it was shown.
  await gotoSettled(page, '/admin/affiliates/payouts');
  await page.getByTestId('affiliate-payout-open').click();
  await page.getByTestId('affiliate-payout-partner').selectOption(partner);
  await expect(page.getByTestId('affiliate-payout-deduction')).toContainText('15');
  await page.getByTestId('affiliate-payout-save').click();
  await page.getByTestId('confirm-dialog-confirm').click(); // no bank details stored
  const row = page.getByTestId('affiliate-payout-row').filter({ hasText: 'Partner ref-ui' }).filter({ has: page.getByTestId('affiliate-payout-deducted') });
  await expect(row.getByTestId('affiliate-payout-deducted')).toContainText('10');
  const payout = await prisma.affiliatePayout.findFirstOrThrow({ where: { orgId, partnerId: partner, deductedMinor: { gt: 0 } } });
  expect(payout).toMatchObject({ amountMinor: 1_500, deductedMinor: 1_000 });
  expect((await prisma.affiliateCommission.findUniqueOrThrow({ where: { id: second } })).payoutId).toBe(payout.id);

  // The partner reads what was taken back, never the admin's side of it.
  const portal = await playwright.request.newContext({ baseURL });
  contexts.push(portal);
  expect((await signInViaApi(portal, partnerEmail, PW, { host: MARKETING_HOST })).ok).toBe(true);
  const list = await portal.get('/affiliate/payouts', { headers: host });
  expect(list.status()).toBe(200);
  expect(await list.text()).toContain('affiliate-debts-table');
  expect(await (await portal.get(`/affiliate/payouts/${payout.id}`, { headers: host })).text()).toContain('affiliate-payout-deducted');
  // A partner cannot record a refund.
  expect((await portal.post(`/api/admin/affiliate/payments/${first}/refunds`, { headers: host, data: { amountMinor: 100, refundedOn: '2026-03-11' } })).status()).toBe(403);
});

/** A partner owing 25 € for one fully refunded payment. */
const debtor = async (code: string) => {
  const partner = await newPartner(code);
  const p = await pay(`${code}-1`, partner);
  await payOut([await approve(p)], partner);
  await refund(p, 10_000, `CN-${code}`);
  return partner;
};
const owed = async (partner: string) => (await prisma.affiliateClawback.aggregate({ where: { orgId, partnerId: partner }, _sum: { openMinor: true } }))._sum.openMinor;
const requestOf = (partner: string) => prisma.affiliateRepaymentRequest.findFirst({ where: { orgId, partnerId: partner, closedAt: null } });

test('a requested repayment is settled in parts by the bank reference, and what cannot be collected is closed with a reason', async () => {
  const partner = await debtor('repay');
  const today = d('2026-04-01T00:00:00Z');
  const ask = (amountMinor: number) => requestRepayment(orgId, partner, { amountMinor, dueAt: d('2026-05-01T00:00:00Z'), today }, actorId);
  const back = (amountMinor: number, bankReference: string) => recordRepayment(orgId, partner, { amountMinor, receivedAt: d('2026-04-10T00:00:00Z'), bankReference }, actorId);

  expect(await codeOf(ask(2_501))).toBe('repayment_exceeds_debt');
  await ask(2_500);
  expect(await codeOf(ask(100))).toBe('request_exists');

  expect(await back(1_000, 'BANK-1')).toMatchObject({ openMinor: 1_500 });
  expect(await codeOf(back(1_000, 'BANK-1'))).toBe('duplicate_repayment');
  expect(await codeOf(back(1_501, 'BANK-2'))).toBe('repayment_exceeds_debt');
  expect(await codeOf(recordRepayment(otherOrgId, partner, { amountMinor: 100, receivedAt: today, bankReference: 'X' }, actorId))).toBe('partner_not_found');
  expect(await owed(partner)).toBe(1_500);
  expect(await requestOf(partner)).toMatchObject({ amountMinor: 2_500, openMinor: 1_500 });

  await withdrawRepaymentRequest(orgId, partner, actorId);
  expect(await requestOf(partner)).toBeNull();
  expect(await owed(partner)).toBe(1_500);

  expect(await codeOf(writeOffDebt(orgId, partner, { amountMinor: 1_500, reason: '  ' }, actorId))).toBe('reason_required');
  expect(await codeOf(writeOffDebt(orgId, partner, { amountMinor: 1_400, reason: 'Insolvent' }, actorId))).toBe('conflict');
  await writeOffDebt(orgId, partner, { amountMinor: 1_500, reason: 'Insolvent' }, actorId);
  expect(await owed(partner)).toBe(0);
  // The debt row stays, with how it was settled.
  const rows = await prisma.affiliateClawback.findMany({ where: { orgId, partnerId: partner }, include: { settlements: { orderBy: { createdAt: 'asc' } } } });
  expect(rows).toHaveLength(1);
  expect(rows[0].amountMinor).toBe(2_500);
  expect(rows[0].settlements.map((s) => [s.kind, s.amountMinor])).toEqual([['REPAYMENT', 1_000], ['WRITE_OFF', 1_500]]);
  const audit = await prisma.auditLog.findFirstOrThrow({ where: { orgId, action: 'affiliate.debt.write_off', targetId: partner } });
  expect(JSON.parse(audit.detail ?? '{}')).toMatchObject({ amountMinor: 1_500, reason: 'Insolvent' });
  expect(await codeOf(back(100, 'BANK-3'))).toBe('no_open_debt');
});

test('an ended partnership asks for what its approved commissions do not cover, and a later refund adds to it', async () => {
  const partner = await newPartner('ended');
  const a = await pay('END-1', partner);
  const b = await pay('END-2', partner);
  await payOut([await approve(a), await approve(b)], partner);
  const open = await approve(await pay('END-3', partner));
  await refund(a, 10_000, 'CN-E1');
  await changePartnerState(orgId, partner, { status: 'TERMINATED', noticeEffectiveAt: d('2026-06-01T00:00:00Z') }, actorId);
  // 25 € owed, 25 € approved: the next payout settles it.
  expect(await requestOf(partner)).toBeNull();

  await refund(b, 4_000, 'CN-E2');
  expect(await requestOf(partner)).toMatchObject({ openMinor: 1_000, createdById: null });
  await payOut([open], partner);
  expect(await owed(partner)).toBe(1_000);
  expect(await requestOf(partner)).toMatchObject({ openMinor: 1_000 });
  await recordRepayment(orgId, partner, { amountMinor: 1_000, receivedAt: d('2026-06-10T00:00:00Z'), bankReference: 'END' }, actorId);
  expect(await requestOf(partner)).toBeNull();
  // It opened by itself, so nobody was mailed.
  expect(await prisma.notificationDelivery.count({ where: { orgId, eventKey: 'affiliate.repaymentRequested' } })).toBe(0);
});

test('the admin reads the e-mail before the request goes out, records the transfer, and the partner sees the request', async ({ page, playwright, baseURL }) => {
  const partner = await debtor('ask-ui');
  const email = uniqueEmail('aff-ref-ask');
  try {
    const user = await seedUser(email, PW, 'AFFILIATE', 'Ada Partner', { orgId });
    await prisma.affiliatePartner.update({ where: { id: partner }, data: { userId: user.id } });
    const deliveries = () => prisma.notificationDelivery.findMany({ where: { orgId, userId: user.id, eventKey: 'affiliate.repaymentRequested' }, select: { channel: true } });

    await page.context().setExtraHTTPHeaders(host);
    await signInAndSettle(page, adminEmail, PW, '/admin');
    await gotoSettled(page, '/admin/affiliates/payouts');
    const row = page.getByTestId('affiliate-debt-ask-ui');
    await expect(row).toContainText('25');
    await row.getByTestId('affiliate-debt-ask').click();
    await page.getByTestId('affiliate-debt-instructions').fill('Acme Sales, IBAN DE00 TEST');
    await page.getByTestId('confirm-dialog-confirm').click();
    const preview = page.getByTestId('affiliate-debt-preview');
    await expect(preview).toContainText(email);
    await expect(preview).toContainText('Acme Sales, IBAN DE00 TEST');
    // Reading it writes and sends nothing.
    expect(await requestOf(partner)).toBeNull();
    expect(await deliveries()).toEqual([]);

    await page.getByTestId('confirm-dialog-confirm').click();
    await expect(row.getByTestId('affiliate-debt-request')).toBeVisible();
    await expect.poll(async () => (await deliveries()).map((x) => x.channel).sort()).toEqual(['email', 'inApp']);

    const portal = await playwright.request.newContext({ baseURL });
    contexts.push(portal);
    expect((await signInViaApi(portal, email, PW, { host: MARKETING_HOST })).ok).toBe(true);
    for (const path of ['/affiliate', '/affiliate/payouts']) {
      const html = await (await portal.get(path, { headers: host })).text();
      expect(html).toContain('affiliate-repayment-request');
      expect(html).toContain('IBAN DE00 TEST');
    }
    expect((await portal.post(`/api/admin/affiliate/debts/${partner}`, { headers: host, data: { action: 'withdraw' } })).status()).toBe(403);

    // Past its day it is on the overview.
    await prisma.affiliateRepaymentRequest.updateMany({ where: { orgId, partnerId: partner }, data: { dueAt: d('2026-01-01T00:00:00Z') } });
    await gotoSettled(page, '/admin/affiliates');
    await page.getByTestId('affiliate-overview-overdue-repayments').click();

    await row.getByTestId('affiliate-debt-repaid').click();
    await page.getByTestId('affiliate-debt-reference').fill('BANK-UI');
    await page.getByTestId('confirm-dialog-confirm').click();
    await expect(page.getByTestId('affiliate-repayments')).toContainText('BANK-UI');
    await expect(row).toHaveCount(0);
    expect(await owed(partner)).toBe(0);
  } finally {
    await prisma.notificationDelivery.deleteMany({ where: { orgId } });
    await prisma.affiliatePartner.update({ where: { id: partner }, data: { userId: null } });
    await cleanupByEmail(email);
  }
});
