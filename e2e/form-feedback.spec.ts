import { expect, test } from '@playwright/test';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';
import { MARKETING_HOST, asHost, gotoSettled, signInAndSettle } from './helpers/auth';

// What a form says when it is filled in wrongly: something, and in the
// reader's language. Plus the thresholds the settings form gained.

const PW = 'FormFeedback123!';
const emails: string[] = [];
const orgIds: string[] = [];

async function admin(vertical: 'INTERNSHIP' | 'MARKETING') {
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const org = await prisma.organization.create({ data: { name: `FF ${stamp}`, slug: `ff-${stamp}`, vertical } });
  orgIds.push(org.id);
  const email = uniqueEmail(`ff-${stamp}`);
  emails.push(email);
  await seedUser(email, PW, 'ADMIN', 'Form Feedback Admin', org.id);
  return { email, orgId: org.id };
}

test.afterAll(async () => {
  await prisma.setting.deleteMany({ where: { orgId: { in: orgIds } } });
  await prisma.companyUsage.deleteMany({ where: { orgId: { in: orgIds } } });
  await prisma.company.deleteMany({ where: { orgId: { in: orgIds } } });
  for (const email of emails) await cleanupByEmail(email);
  await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
  await prisma.$disconnect();
});

for (const [locale, text] of [['tr', 'Geçerli bir e-posta adresi değil.'], ['de', 'Das ist keine gültige E-Mail-Adresse.']] as const) {
  test(`the sign-in form names a wrong address in the visitor's language (${locale})`, async ({ page, baseURL }) => {
    await page.context().addCookies([{ name: 'locale', value: locale, url: baseURL! }]);
    await gotoSettled(page, '/auth/signin');
    // The browser itself accepts an address without a dot; the form does not.
    await page.locator('input[name="email"]').fill('ayse@example');
    await page.locator('input[name="password"]').fill('whatever');
    await page.locator('form button[type="submit"]').first().click();
    await expect(page.getByText(text)).toBeVisible();
    await expect(page.getByText('Invalid email')).toHaveCount(0);
  });
}

test('an empty announcement, goal or reply says what is missing', async ({ page }) => {
  const { email } = await admin('INTERNSHIP');
  await signInAndSettle(page, email, PW, '/admin');
  for (const path of ['announcements', 'goal-templates', 'message-templates']) {
    await gotoSettled(page, `/admin/${path}`);
    await page.locator('main form button[type="submit"]').first().click();
    await expect(page.getByRole('alert').filter({ hasText: 'Write the text in at least one language.' })).toBeVisible();
  }
});

test('the hiring thresholds are on the form, checked against their bounds', async ({ page }) => {
  const { email } = await admin('INTERNSHIP');
  await signInAndSettle(page, email, PW, '/admin');
  await gotoSettled(page, '/admin/settings?tab=pipeline');
  await expect(page.getByTestId('settings-form')).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
  await expect(page.getByTestId('setting-usageDropThresholdPct')).toHaveCount(0);
  const stall = page.getByTestId('setting-hiringStallDays');
  await expect(stall).toHaveValue('14');
  await stall.fill('21');
  await page.getByTestId('settings-form').locator('button[type="submit"]').click();
  const stored = async () => (await (await page.request.get('/api/admin/settings')).json()).settings.hiringStallDays;
  await expect.poll(stored).toBe('21');
  expect((await page.request.put('/api/admin/settings', { data: { hiringStallDays: '0' } })).status()).toBe(400);
  expect(await stored()).toBe('21');
});

test('the usage thresholds appear once a feed has written usage', async ({ page }) => {
  const { email, orgId } = await admin('MARKETING');
  await page.setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, email, PW, '/admin');
  await gotoSettled(page, '/admin/settings?tab=sales');
  await expect(page.getByTestId('sales-won-target')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('setting-usageDropThresholdPct')).toHaveCount(0);

  const company = await prisma.company.create({ data: { name: 'FF Account', orgId } });
  await prisma.companyUsage.create({ data: { orgId, companyId: company.id, date: new Date('2026-01-05'), transactions: 3 } });
  await gotoSettled(page, '/admin/settings?tab=sales');
  const drop = page.getByTestId('setting-usageDropThresholdPct');
  await expect(drop).toHaveValue('40');
  await expect(page.getByTestId('setting-hiringStallDays')).toHaveCount(0);
  await drop.fill('25');
  await page.getByTestId('settings-form').locator('button[type="submit"]').click();
  await expect.poll(async () => (await prisma.setting.findFirst({ where: { orgId, key: 'usageDropThresholdPct' } }))?.value).toBe('25');
});
