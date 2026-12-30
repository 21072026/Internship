import { test, expect } from '@playwright/test';
import { signInAndSettle, MARKETING_HOST, asHost } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

const PASSWORD = 'AffLoadFail123!';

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
  monthAligned: true,
  timeZone: 'Europe/Berlin',
};

const PAGES: { url: string; api: string }[] = [
  { url: '/admin/affiliates', api: '/api/admin/affiliate/overview' },
  { url: '/admin/affiliates/partners', api: '/api/admin/affiliate/partners' },
  { url: '/admin/affiliates/applications', api: '/api/admin/affiliate/applications' },
  { url: '/admin/affiliates/customers', api: '/api/admin/affiliate/customers' },
  { url: '/admin/affiliates/commissions', api: '/api/admin/affiliate/commissions' },
  { url: '/admin/affiliates/payments', api: '/api/admin/affiliate/payments' },
  { url: '/admin/affiliates/payouts', api: '/api/admin/affiliate/payouts' },
  { url: '/admin/affiliates/funnel', api: '/api/admin/affiliate/funnel' },
  { url: '/admin/affiliates/import', api: '/api/admin/affiliate/settings' },
  { url: '/admin/affiliates/migration', api: '/api/admin/affiliate/settings' },
  { url: '/admin/affiliates/settings', api: '/api/admin/affiliate/settings' },
];

// #4530: the programme screens fail like every other admin screen, and one
// settings section never throws away what is being written in another.
test.describe('Affiliate admin when a request fails', () => {
  test.use({ serviceWorkers: 'block' });
  let orgId = '';
  const email = uniqueEmail('aff-load');

  test.beforeAll(async () => {
    const stamp = Date.now();
    orgId = (await prisma.organization.create({ data: { name: `Acme Sales ${stamp}`, slug: `aff-load-${stamp}`, vertical: 'MARKETING' } })).id;
    await seedUser(email, PASSWORD, 'ADMIN', 'Affiliate Load Admin', orgId);
  });
  test.afterAll(async () => {
    await cleanupByEmail(email);
    await prisma.affiliateProgramSettings.deleteMany({ where: { orgId } }).catch(() => {});
    await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
  });

  test('every programme screen offers a retry', async ({ page }) => {
    test.setTimeout(180_000);
    await page.setExtraHTTPHeaders(asHost(MARKETING_HOST));
    await signInAndSettle(page, email, PASSWORD, '/admin');
    for (const { url, api } of PAGES) {
      await test.step(url, async () => {
        let down = true;
        const handler = (route: import('@playwright/test').Route) =>
          down && route.request().method() === 'GET' && new URL(route.request().url()).pathname === api
            ? route.abort('connectionfailed')
            : route.fallback();
        await page.route('**/api/**', handler);
        await page.goto(url);
        const failed = page.locator('main').getByTestId('load-error').first();
        await expect(failed).toBeVisible();
        down = false;
        await failed.getByTestId('load-error-retry').click();
        await expect(page.locator('main').getByTestId('load-error')).toHaveCount(0);
        await page.unroute('**/api/**', handler);
      });
    }
  });

  test('saving the plan keeps the contract text being written on the next tab', async ({ page }) => {
    await page.setExtraHTTPHeaders(asHost(MARKETING_HOST));
    await signInAndSettle(page, email, PASSWORD, '/admin');
    expect((await page.request.put('/api/admin/affiliate/settings/plan', { headers: asHost(MARKETING_HOST), data: PLAN })).status()).toBe(200);
    await page.goto('/admin/affiliates/settings?tab=contract');
    await page.getByTestId('affiliate-contract-en').fill('Half-written contract');
    await page.locator('#affiliate-settings-tab-plan').click();
    const plan = page.getByTestId('affiliate-plan-phase-percent').locator('input').first();
    await plan.fill('12');
    const saved = page.waitForResponse((r) => r.url().includes('/settings/plan') && r.request().method() === 'PUT');
    const reread = page.waitForResponse((r) => r.url().endsWith('/api/admin/affiliate/settings') && r.request().method() === 'GET');
    await page.getByTestId('affiliate-save-plan').click();
    expect((await saved).ok()).toBe(true);
    await reread;
    await page.locator('#affiliate-settings-tab-contract').click();
    await expect(page.getByTestId('affiliate-contract-en')).toHaveValue('Half-written contract');

    // It is still unsaved, so leaving asks.
    await page.locator('a[href="/admin/affiliates/partners"]').first().click();
    await expect(page.getByRole('dialog')).toContainText('unsaved changes');
  });
});
