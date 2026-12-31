import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, seedUser, uniqueEmail } from './helpers/db';

const PASSWORD = 'ReportLinks123!';

// #4888: a report forgot its period and filters on a reload and could not be
// sent as a link; a report that did not load offered no way to try again.
test.describe('Reports keep their period and filters in the address', () => {
  const admin = uniqueEmail('report-links');
  test.beforeAll(async () => { await seedUser(admin, PASSWORD, 'ADMIN', 'Report Links Admin'); });
  test.afterAll(async () => { await cleanupByEmail(admin); });

  test('a period, a report and a tab survive a reload; a wrong value falls back', async ({ page }) => {
    test.setTimeout(150_000);
    await signInAndSettle(page, admin, PASSWORD, '/admin');

    await page.goto('/admin/analytics/outcomes');
    const today = await page.getByTestId('outcomes-to').inputValue();
    await page.getByTestId('outcomes-from').fill('2026-02-03');
    await expect(page).toHaveURL(/from=2026-02-03/);
    // The default end is "today", so it is not frozen into the link.
    expect(page.url()).not.toContain('to=');
    await page.reload();
    await expect(page.getByTestId('outcomes-from')).toHaveValue('2026-02-03');
    await page.goto('/admin/analytics/outcomes?from=2026-02-31&to=x');
    await expect(page.getByTestId('outcomes-to')).toHaveValue(today);
    await expect(page.getByTestId('outcomes-from')).not.toHaveValue('2026-02-31');

    await page.goto('/admin/reports');
    const picker = page.getByTestId('report-picker');
    const second = await picker.locator('option').nth(1).getAttribute('value');
    await picker.selectOption(second!);
    await expect(page).toHaveURL(new RegExp(`report=${second}`));
    await page.reload();
    await expect(picker).toHaveValue(second!);
    await page.goto('/admin/reports?report=nope');
    await expect(picker).not.toHaveValue(second!);

    await page.goto('/admin/analytics?range=90');
    await expect(page.locator('main select').first()).toHaveValue('90');

    await page.goto('/admin/safeguarding');
    await page.getByTestId('safeguarding-tab-reviewed').click();
    await expect(page).toHaveURL(/status=reviewed/);
    await page.getByTestId('safeguarding-search').fill('secret words');
    await page.reload();
    await expect(page.getByTestId('safeguarding-tab-reviewed')).toHaveAttribute('aria-selected', 'true');
    expect(page.url()).not.toContain('secret');

    await page.goto('/admin/insights');
    await page.getByTestId('insights-tab-weekly-reports').click();
    await page.reload();
    await expect(page.getByTestId('insights-tab-weekly-reports')).toHaveAttribute('aria-selected', 'true');
  });

  test('a report that did not load can be asked again', async ({ page }) => {
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    let broken = true;
    await page.route('**/api/admin/analytics/outcomes?*', (route) => (broken ? route.fulfill({ status: 500, body: '{}' }) : route.continue()));
    await page.goto('/admin/analytics/outcomes');
    await expect(page.getByTestId('outcomes-load-error')).toBeVisible();
    broken = false;
    await page.getByTestId('outcomes-load-error-retry').click();
    await expect(page.getByTestId('outcomes-load-error')).toHaveCount(0);
  });
});
