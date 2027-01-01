import { test, expect } from '@playwright/test';
import { prisma, seedUser, setOrgFeature, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAsFreshUser, signInAndSettle, asHost, MARKETING_HOST } from './helpers/auth';

// A record that points at somebody whose account was switched off says so, and
// can still be corrected or stopped.
test.afterAll(async () => {
  await prisma.$disconnect();
});

const PW = 'AdminPass123!';

test('a role and a scheduled report name the person whose account is off', async ({ page }) => {
  const stamp = Date.now();
  const email = uniqueEmail('off-admin');
  const gone = uniqueEmail('off-gone');
  const org = await prisma.organization.create({ data: { name: `OFF ${stamp}`, slug: `off-${stamp}` } });
  try {
    await seedUser(email, PW, 'ADMIN', 'Off Admin', org.id);
    const company = await prisma.company.create({ data: { orgId: org.id, name: `OFF Co ${stamp}` } });
    const left = await seedUser(gone, PW, 'COMPANY', 'Greta Gone', org.id);
    await prisma.user.update({ where: { id: left.id }, data: { companyId: company.id, isActive: false } });
    const role = await prisma.requisition.create({ data: { orgId: org.id, companyId: company.id, title: 'Left behind', status: 'OPEN', openings: 1, ownerId: left.id } });
    await setOrgFeature(org.id, 'ADVANCED_ANALYTICS', true);
    const sub = await prisma.reportSubscription.create({
      data: { orgId: org.id, reportKey: 'pipeline-funnel', cadence: 'WEEKLY', dayOfWeek: 1, hour: 6, locale: 'en', format: 'EMAIL_SUMMARY', recipientUserId: left.id, createdById: left.id },
    });
    await signInAsFreshUser(page, email, PW, '/admin');

    await page.goto('/admin/requisitions');
    await expect(page.getByText('Greta Gone (Account off)')).toBeVisible();
    await page.getByRole('button', { name: /^Edit/ }).first().click();
    const form = page.getByRole('dialog');
    await expect(form.getByLabel('Owner')).toHaveValue(left.id);
    await form.getByLabel('City').fill('Kassel');
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(form).toHaveCount(0);
    expect(await prisma.requisition.findUnique({ where: { id: role.id }, select: { city: true, ownerId: true } })).toEqual({ city: 'Kassel', ownerId: left.id });

    await page.goto('/admin/reports/subscriptions');
    const card = page.getByTestId(`report-sub-${sub.id}`);
    await expect(card.getByTestId('report-sub-recipient-off')).toHaveText('(Account off)');
    // Stopping it is allowed, starting it again is not.
    await card.getByTestId('report-sub-toggle').click();
    await expect(card).toContainText('Paused');
    expect((await page.request.patch(`/api/admin/report-subscriptions/${sub.id}`, { data: { isActive: true } })).status()).toBe(400);
  } finally {
    await prisma.reportSubscription.deleteMany({ where: { orgId: org.id } });
    await prisma.requisition.deleteMany({ where: { orgId: org.id } });
    for (const address of [email, gone]) await cleanupByEmail(address);
    await prisma.company.deleteMany({ where: { orgId: org.id } });
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => undefined);
  }
});

test('settings say that the default lead owner can no longer receive requests', async ({ page }) => {
  const stamp = Date.now();
  const email = uniqueEmail('off-mk');
  const gone = uniqueEmail('off-rep');
  const org = await prisma.organization.create({ data: { name: `OFFM ${stamp}`, slug: `offm-${stamp}`, vertical: 'MARKETING' } });
  try {
    await seedUser(email, PW, 'ADMIN', 'Off Admin', org.id);
    const rep = await seedUser(gone, PW, 'MENTOR', 'Rudi Rep', org.id);
    await prisma.setting.create({ data: { orgId: org.id, key: 'defaultLeadOwnerId', value: rep.id } });
    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
    await signInAndSettle(page, email, PW, '/admin');
    await page.goto('/admin/settings?tab=sales');
    await expect(page.getByTestId('default-lead-owner-select').locator('option:checked')).toHaveText('Rudi Rep');
    await expect(page.getByTestId('default-lead-owner-gone')).toHaveCount(0);
    await prisma.user.update({ where: { id: rep.id }, data: { isActive: false } });
    await page.reload();
    await expect(page.getByTestId('default-lead-owner-gone')).toBeVisible();
    await expect(page.getByTestId('default-lead-owner-select').locator('option:checked')).toHaveText('Account off');
  } finally {
    await prisma.setting.deleteMany({ where: { orgId: org.id } });
    for (const address of [email, gone]) await cleanupByEmail(address);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => undefined);
  }
});

test('a roster feed whose host no longer resolves can still be switched off', async ({ page }) => {
  const stamp = Date.now();
  const email = uniqueEmail('off-feed');
  const org = await prisma.organization.create({ data: { name: `OFFF ${stamp}`, slug: `offf-${stamp}` } });
  try {
    await seedUser(email, PW, 'ADMIN', 'Off Admin', org.id);
    await setOrgFeature(org.id, 'INTEGRATIONS_API', true);
    const feed = await prisma.rosterFeed.create({
      data: { orgId: org.id, name: 'Old HR export', url: 'https://gone.invalid/roster.csv', enabled: true, columnMap: { email: 'mail', fullName: 'name' } },
    });
    await signInAsFreshUser(page, email, PW, '/admin');
    const at = `/api/admin/roster-feeds/${feed.id}`;
    expect((await page.request.patch(at, { data: { enabled: true } })).status()).toBe(400);
    expect((await page.request.patch(at, { data: { enabled: false, url: 'https://other.invalid/roster.csv' } })).status()).toBe(400);
    const off = await page.request.patch(at, { data: { enabled: false } });
    expect(await off.json()).toMatchObject({ feed: { enabled: false } });
  } finally {
    await prisma.rosterFeed.deleteMany({ where: { orgId: org.id } });
    await cleanupByEmail(email);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => undefined);
  }
});
