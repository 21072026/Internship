import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { setOrgFeatureFor } from './helpers/entitlements';

test.afterAll(async () => {
  await prisma.$disconnect();
});

// Premium Faz 2 (#540): the full analytics report page is locked until the
// org has ADVANCED_ANALYTICS (#1740); enabled, it renders funnel/trends/mentor/
// cohort sections ready for the browser's print-to-PDF pipeline. Restores the
// flag in finally.
test('full report page is locked by default and renders once premium analytics is enabled', async ({ page }) => {
  const adminEmail = uniqueEmail('report-admin');
  const pw = 'ReportPass123';
  await seedUser(adminEmail, pw, 'ADMIN', 'Report Admin');

  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', adminEmail);
    await page.fill('input[type="password"]', pw);
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });

    // Locked by default — and the premium export buttons are hidden on the
    // analytics page.
    await page.goto('/admin/analytics/report');
    await expect(page.getByTestId('report-locked')).toBeVisible({ timeout: 10_000 });
    await page.goto('/admin/analytics');
    await page.getByTestId('analytics-reports-menu').click();
    await expect(page.getByTestId('outcomes-link')).toBeVisible();
    await expect(page.getByTestId('full-report-link')).toHaveCount(0);

    // The report explorer shows the same notice, and no download that would be refused.
    await page.goto('/admin/reports');
    await expect(page.getByTestId('premium-analytics-locked')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('report-export-csv')).toHaveCount(0);

    // Enable the tier → report renders, buttons appear.
    await setOrgFeatureFor(page, 'ADVANCED_ANALYTICS', true);

    await page.goto('/admin/reports');
    await expect(page.getByTestId('report-export-csv')).toBeVisible({ timeout: 10_000 });
    await page.goto('/admin/analytics/report');
    await expect(page.getByTestId('full-report')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('heading', { name: /Full analytics report/i })).toBeVisible();

    await page.goto('/admin/analytics');
    await page.getByTestId('analytics-reports-menu').click();
    await expect(page.getByTestId('full-report-link')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('full-report-excel')).toBeVisible();
  } finally {
    await setOrgFeatureFor(page, 'ADVANCED_ANALYTICS', false).catch(() => {});
    await cleanupByEmail(adminEmail);
  }
});
