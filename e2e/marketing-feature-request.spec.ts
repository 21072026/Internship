import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInViaApi, asHost, MARKETING_HOST } from './helpers/auth';
import { dismissConsentBanner } from './helpers/consent';
import { planLimits } from '../src/lib/orgPlans';

// A new sales organization at the plan wall. The programme price list is not
// theirs: no programme plan or price is shown, and the request reaches the
// organization that answers the public form on that host.
//
// `publicHost` is unique: whoever held it gets it back in afterAll, the way
// marketing-demo-form.spec.ts does.

test.describe.configure({ mode: 'serial' });

const PW = 'FeatureAsk123!';
const stamp = `${Date.now()}`;
const operatorEmail = uniqueEmail('feature-ask-operator');
const buyerEmail = uniqueEmail('feature-ask-buyer');
let operatorOrg = '';
let buyerOrg = '';
let operatorId = '';
let previousHolderId: string | null = null;

test.beforeAll(async () => {
  const holder = await prisma.organization.findUnique({ where: { publicHost: MARKETING_HOST }, select: { id: true, slug: true } });
  if (holder && !holder.slug.startsWith('feature-ask-')) previousHolderId = holder.id;
  if (holder) await prisma.organization.update({ where: { id: holder.id }, data: { publicHost: null } });
  operatorOrg = (await prisma.organization.create({ data: { name: `Ask Operator ${stamp}`, slug: `feature-ask-op-${stamp}`, vertical: 'MARKETING', publicHost: MARKETING_HOST } })).id;
  buyerOrg = (await prisma.organization.create({ data: { name: `Acme Sales ${stamp}`, slug: `feature-ask-buyer-${stamp}`, vertical: 'MARKETING', plan: 'FREE' } })).id;
  operatorId = (await seedUser(operatorEmail, PW, 'ADMIN', 'Ask Operator', operatorOrg)).id;
  await seedUser(buyerEmail, PW, 'ADMIN', 'Bea Buyer', buyerOrg);
});

test.afterAll(async () => {
  await prisma.companyInquiry.deleteMany({ where: { orgId: operatorOrg } });
  await prisma.mentorshipRelation.deleteMany({ where: { orgId: buyerOrg } });
  await prisma.user.deleteMany({ where: { orgId: buyerOrg, email: { not: buyerEmail } } });
  for (const email of [operatorEmail, buyerEmail]) await cleanupByEmail(email);
  await prisma.organization.deleteMany({ where: { id: { in: [operatorOrg, buyerOrg] } } }).catch(() => {});
  if (previousHolderId) await prisma.organization.update({ where: { id: previousHolderId }, data: { publicHost: MARKETING_HOST } });
  await prisma.$disconnect();
});

test('a locked report is asked for with one click and reaches the operator once', async ({ page }) => {
  await page.setExtraHTTPHeaders(asHost(MARKETING_HOST));
  expect((await signInViaApi(page.request, buyerEmail, PW, { host: MARKETING_HOST })).ok).toBe(true);
  await page.goto('/admin/analytics/executive');
  await dismissConsentBanner(page);

  const prompt = page.getByTestId('upgrade-prompt');
  await expect(prompt.getByTestId('ask-feature')).toBeVisible({ timeout: 20_000 });
  await expect(prompt).not.toContainText(/€|Program\b|Community|Enterprise/);
  await expect(prompt.getByTestId('upgrade-prompt-request')).toHaveCount(0);
  await prompt.getByTestId('ask-feature').click();
  await expect(prompt.getByTestId('ask-feature-sent')).toBeVisible();
  await expect(prompt.getByRole('link', { name: /billing/i })).toHaveCount(0);

  // A second visit says it is waiting, and asking again adds nothing.
  await page.reload();
  await expect(page.getByTestId('ask-feature-sent')).toBeVisible({ timeout: 20_000 });
  const again = await page.request.post('/api/org/feature-request', { headers: asHost(MARKETING_HOST), data: { feature: 'ADVANCED_ANALYTICS' } });
  expect(again.status()).toBe(200);

  const rows = await prisma.companyInquiry.findMany({ where: { email: buyerEmail } });
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ orgId: operatorOrg, companyName: `Acme Sales ${stamp}`, contactName: 'Bea Buyer', status: 'NEW' });
  expect(rows[0].message).toContain('Advanced analytics');
  const told = await prisma.notification.findMany({ where: { userId: operatorId, type: 'signup.companyInquiry' }, select: { link: true } });
  expect(told).toEqual([{ link: `/admin/company-inquiries?status=ALL&search=${encodeURIComponent(`Acme Sales ${stamp}`.slice(0, 30).trim())}` }]);
  expect(await prisma.notificationDelivery.count({ where: { userId: operatorId, eventKey: 'signup.companyInquiry', channel: 'email' } })).toBe(1);

  const unknown = await page.request.post('/api/org/feature-request', { headers: asHost(MARKETING_HOST), data: { feature: 'EVERYTHING' } });
  expect(unknown.status()).toBe(400);
});

test('no demo requests are promised to an organization without a form', async ({ page }) => {
  await page.setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInViaApi(page.request, buyerEmail, PW, { host: MARKETING_HOST });
  await page.goto('/admin/company-inquiries');
  await expect(page.getByTestId('empty-company-inquiries')).toContainText('no demo form of its own yet', { timeout: 20_000 });
  const own = await page.request.get('/api/admin/company-inquiries', { headers: asHost(MARKETING_HOST) });
  expect(await own.json()).toMatchObject({ hasPublicForm: false });
});

test('the operator has nobody to ask, and is not offered it', async ({ request }) => {
  await signInViaApi(request, operatorEmail, PW, { host: MARKETING_HOST });
  const res = await request.get('/api/org/feature-request?feature=ADVANCED_ANALYTICS', { headers: asHost(MARKETING_HOST) });
  expect(await res.json()).toEqual({ available: false, open: false });
});

test('the programme band does not stop a sales organization', async ({ request }) => {
  const limits = planLimits('FREE');
  const rep = await seedUser(uniqueEmail('feature-ask-rep'), 'x', 'MENTOR', 'Ask Rep', buyerOrg);
  const lead = (i: number) =>
    prisma.user.create({ data: { email: `askfill.${i}.${stamp}@import.local`, password: '!x', role: 'MENTEE', fullName: `Ask Lead ${i}`, skills: [], orgId: buyerOrg } });
  for (let i = 0; i < limits.maxActiveRelations!; i++) {
    await prisma.mentorshipRelation.create({ data: { mentorId: rep.id, menteeId: (await lead(i)).id, orgId: buyerOrg, status: 'ACTIVE' } });
  }
  const next = await lead(999);

  await signInViaApi(request, buyerEmail, PW, { host: MARKETING_HOST });
  const assigned = await request.post('/api/mentorship', { headers: asHost(MARKETING_HOST), data: { mentorId: rep.id, menteeId: next.id } });
  expect(assigned.status(), await assigned.text()).toBeLessThan(300);
});
