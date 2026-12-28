import crypto from 'node:crypto';
import { test, expect, type APIRequestContext } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInViaApi, signInAndSettle, gotoSettled, MARKETING_HOST, asHost } from './helpers/auth';

/**
 * Partner term periods (#4075, src/lib/affiliatePartnerTermsRule.ts): a partner's
 * dated special / programme terms, a customer keeping the terms of the period it
 * first paid in, CONTINUE vs RESTART counting, and the guard that a period never
 * starts on or before a payment. The engine's arithmetic is pinned by
 * scripts/test/affiliate-commission-rule.test.mjs; this spec walks the real
 * route → writer → engine path once.
 *
 * SYNTHETIC ONLY: throwaway MARKETING orgs, invented references and rates.
 */

const PW = 'AffTerms123!';
const host = asHost(MARKETING_HOST);
const STAMP = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
const PLAN = {
  currency: 'EUR',
  tiers: [{ upToMinor: 1_000, commissionMinor: 300 }],
  topCommissionMinor: 900,
  percentBps: 1_000,
  switchAtCustomer: 3,
  boundaryCustomer: 'PERCENT',
  windowMonths: 24,
  payoutDays: 7,
  afterNotice: 'RUN_OUT',
  monthAligned: false,
  timeZone: 'Europe/Berlin',
};

let orgId = '';
let otherOrgId = '';
let partnerId = '';
let otherPartnerId = '';
let email = '';
let api: APIRequestContext;

const terms = (id = partnerId) => `/api/admin/affiliate/partners/${id}/terms`;
const pay = (data: Record<string, unknown>) =>
  api.post('/api/admin/affiliate/payments', { headers: host, data: { partnerId, ...data } });
const commissionOf = async (ref: string) => {
  const p = await prisma.affiliatePayment.findFirstOrThrow({ where: { orgId, externalPaymentRef: ref }, select: { commission: { select: { kind: true, amountMinor: true } } } });
  return p.commission ? `${p.commission.kind}:${p.commission.amountMinor}` : 'none';
};

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ playwright, baseURL }) => {
  orgId = (await prisma.organization.create({ data: { name: `Acme Sales Terms ${STAMP}`, slug: `aff-terms-${STAMP}`, vertical: 'MARKETING' } })).id;
  otherOrgId = (await prisma.organization.create({ data: { name: `Acme Other Terms ${STAMP}`, slug: `aff-terms-o-${STAMP}`, vertical: 'MARKETING' } })).id;
  partnerId = (await prisma.affiliatePartner.create({ data: { orgId, code: `terms-${STAMP}`, displayName: 'Terms Partner' } })).id;
  otherPartnerId = (await prisma.affiliatePartner.create({ data: { orgId: otherOrgId, code: `terms-o-${STAMP}`, displayName: 'Other Partner' } })).id;
  email = uniqueEmail('aff-terms-admin');
  await seedUser(email, PW, 'ADMIN', 'Terms Admin', { orgId });
  api = await playwright.request.newContext({ baseURL });
  expect((await signInViaApi(api, email, PW, { host: MARKETING_HOST })).ok).toBe(true);
  expect((await api.put('/api/admin/affiliate/settings/plan', { headers: host, data: PLAN })).status()).toBe(200);
});

test.afterAll(async () => {
  await api?.dispose();
  for (const id of [orgId, otherOrgId]) {
    if (!id) continue;
    const where = { orgId: id };
    await prisma.job.deleteMany({ where }).catch(() => {});
    await prisma.affiliateCommission.deleteMany({ where }).catch(() => {});
    await prisma.affiliatePayment.deleteMany({ where }).catch(() => {});
    await prisma.affiliateCustomer.deleteMany({ where }).catch(() => {});
    await prisma.affiliatePartnerTerms.deleteMany({ where }).catch(() => {});
    await prisma.affiliatePartner.deleteMany({ where }).catch(() => {});
    await prisma.affiliateProgramSettings.deleteMany({ where }).catch(() => {});
    await prisma.auditLog.deleteMany({ where }).catch(() => {});
  }
  if (email) await cleanupByEmail(email);
  for (const id of [orgId, otherOrgId]) if (id) await prisma.organization.deleteMany({ where: { id } }).catch(() => {});
  await prisma.$disconnect();
});

test('special terms until a date, then programme terms counted from zero; old customers keep theirs', async () => {
  // Before any payment a period may start in the past (the migration's case).
  const special = await api.post(terms(), {
    headers: host,
    data: { effectiveFrom: '2026-01-01', kind: 'SPECIAL', percentBps: 2_500, switchAtCustomer: 1, windowMonths: 60, counter: 'CONTINUE' },
  });
  expect(special.status()).toBe(201);
  expect((await api.post(terms(), { headers: host, data: { effectiveFrom: '2026-06-01', kind: 'STANDARD', counter: 'RESTART' } })).status()).toBe(201);
  // A programme period carries no values; a taken day is refused.
  const mixed = await api.post(terms(), { headers: host, data: { effectiveFrom: '2026-03-01', kind: 'STANDARD', percentBps: 100, counter: 'RESTART' } });
  expect(mixed.status()).toBe(400);
  expect((await mixed.json()).issues).toEqual([{ field: 'percentBps', code: 'combination' }]);
  expect((await api.post(terms(), { headers: host, data: { effectiveFrom: '2026-06-01', kind: 'STANDARD', counter: 'CONTINUE' } })).status()).toBe(400);

  // A: first paid under the special terms → 25 % from customer no. 1.
  expect((await pay({ customerExternalRef: `A-${STAMP}`, amountMinor: 2_000, receivedOn: '2026-02-10', externalPaymentRef: `A1-${STAMP}` })).status()).toBe(201);
  expect(await commissionOf(`A1-${STAMP}`)).toBe('PERCENT:500');
  // B: first paid after the switch back, counted from zero → the one-off commission.
  expect((await pay({ customerExternalRef: `B-${STAMP}`, amountMinor: 2_000, receivedOn: '2026-07-10', externalPaymentRef: `B1-${STAMP}` })).status()).toBe(201);
  expect(await commissionOf(`B1-${STAMP}`)).toBe('TIER:900');
  // A again, after the change: still its own 25 %.
  expect((await pay({ customerExternalRef: `A-${STAMP}`, amountMinor: 2_000, receivedOn: '2026-08-10', externalPaymentRef: `A2-${STAMP}` })).status()).toBe(201);
  expect(await commissionOf(`A2-${STAMP}`)).toBe('PERCENT:500');

  // Now that payments fall in both periods, neither may go and nothing may start before the latest one.
  const list = await (await api.get(terms(), { headers: host })).json();
  expect(list.rows.map((r: { effectiveFrom: string; kind: string; removable: boolean }) => `${r.effectiveFrom}:${r.kind}:${r.removable}`)).toEqual([
    '2026-01-01:SPECIAL:false',
    '2026-06-01:STANDARD:false',
  ]);
  expect(list.earliestFrom).toBe('2026-08-11');
  const past = await api.post(terms(), { headers: host, data: { effectiveFrom: '2026-08-01', kind: 'SPECIAL', percentBps: 3_000, counter: 'CONTINUE' } });
  expect(past.status()).toBe(400);
  expect((await past.json()).issues).toEqual([{ field: 'effectiveFrom', code: 'past' }]);
  expect((await api.delete(`${terms()}/${list.rows[0].id}`, { headers: host })).status()).toBe(409);

  // A future period can be added and removed again; both leave an audit row.
  const future = await api.post(terms(), { headers: host, data: { effectiveFrom: '2027-01-01', kind: 'SPECIAL', windowMonths: 36, counter: 'CONTINUE' } });
  expect(future.status()).toBe(201);
  expect((await api.delete(`${terms()}/${(await future.json()).id}`, { headers: host })).status()).toBe(200);
  const actions = (await prisma.auditLog.findMany({ where: { orgId, targetId: partnerId, action: { startsWith: 'affiliate.partner_terms.' } }, select: { action: true } })).map((a) => a.action);
  expect(actions.filter((a) => a.endsWith('.add'))).toHaveLength(3);
  expect(actions.filter((a) => a.endsWith('.remove'))).toHaveLength(1);
});

test('RESUME (#4239): a programme-terms counting option only; one that moves nothing earned is stored', async () => {
  const special = await api.post(terms(), { headers: host, data: { effectiveFrom: '2027-03-01', kind: 'SPECIAL', percentBps: 2_500, counter: 'RESUME' } });
  expect(special.status()).toBe(400);
  expect((await special.json()).issues).toEqual([{ field: 'counter', code: 'combination' }]);
  const resume = await api.post(terms(), { headers: host, data: { effectiveFrom: '2027-03-01', kind: 'STANDARD', counter: 'RESUME' } });
  expect(resume.status()).toBe(201);
  const list = await (await api.get(terms(), { headers: host })).json();
  expect(list.rows.at(-1)).toMatchObject({ effectiveFrom: '2027-03-01', kind: 'STANDARD', counter: 'RESUME', removable: true });
  expect((await api.delete(`${terms()}/${(await resume.json()).id}`, { headers: host })).status()).toBe(200);
});

test('another organisation’s partner is a 404, read and write', async () => {
  expect((await api.get(terms(otherPartnerId), { headers: host })).status()).toBe(404);
  expect((await api.post(terms(otherPartnerId), { headers: host, data: { effectiveFrom: '2027-01-01', kind: 'STANDARD', counter: 'RESTART' } })).status()).toBe(404);
  expect(await prisma.affiliatePartnerTerms.count({ where: { partnerId: otherPartnerId } })).toBe(0);
});

test('the partner list opens the terms dialog with the periods and their effective values', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(host);
  await signInAndSettle(page, email, PW, '/admin');
  await gotoSettled(page, '/admin/affiliates/partners');
  await page.getByTestId(`affiliate-row-menu-terms-${STAMP}`).click();
  await page.getByRole('button', { name: 'Commission terms' }).click();
  const dialog = page.getByTestId('affiliate-terms-dialog');
  await expect(dialog.getByTestId('affiliate-terms-row')).toHaveCount(2);
  await expect(dialog.getByTestId('affiliate-terms-row').first()).toContainText('25 % from paying customer no. 1, 60 months per customer');
  await expect(dialog.getByTestId('affiliate-terms-row').nth(1)).toContainText('10 % from paying customer no. 3, 24 months per customer');
  await expect(dialog.getByTestId('affiliate-terms-remove')).toHaveCount(0);
  await expect(dialog.getByTestId('affiliate-terms-from')).toHaveValue('2026-08-11');
});
