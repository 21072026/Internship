import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, seedUser, uniqueEmail } from './helpers/db';

const PASSWORD = 'ListAddress123!';

// #4539: these lists forgot their filters on Back, on a reload and in a shared
// link. docs/lists.md: a list keeps its state in the address.
test.describe('Admin lists keep their filters in the address', () => {
  const admin = uniqueEmail('list-address');
  test.beforeAll(async () => { await seedUser(admin, PASSWORD, 'ADMIN', 'List Address Admin'); });
  test.afterAll(async () => { await cleanupByEmail(admin); });

  test('filters survive a reload and an unknown value falls back', async ({ page }) => {
    test.setTimeout(120_000);
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    const main = page.locator('main');

    await page.goto('/admin/activity');
    await main.locator('select').first().selectOption('ERROR');
    await expect(page).toHaveURL(/level=ERROR/);
    await page.reload();
    await expect(main.locator('select').first()).toHaveValue('ERROR');

    await page.goto('/admin/audit');
    await page.getByTestId('audit-filter-action').fill('LIST_ADDRESS');
    await expect(page).toHaveURL(/action=LIST_ADDRESS/);
    await page.reload();
    await expect(page.getByTestId('audit-filter-action')).toHaveValue('LIST_ADDRESS');

    await page.goto('/admin/health');
    await page.getByTestId('health-count-WATCH').click();
    await expect(page).toHaveURL(/band=WATCH/);
    await page.reload();
    await expect(page.getByTestId('health-filter-band')).toHaveValue('WATCH');
    await page.goto('/admin/health?band=NOPE');
    await expect(page.getByTestId('health-filter-band')).toHaveValue('');

    await page.goto('/admin/placements');
    await page.getByTestId('placements-include-reversed').check();
    await expect(page).toHaveURL(/includeReversed=1/);
    await page.reload();
    await expect(page.getByTestId('placements-include-reversed')).toBeChecked();

    await page.goto('/admin/mentor-applications');
    await page.getByTestId('mentor-applications-tab-approved').click();
    await expect(page).toHaveURL(/status=APPROVED/);
    await page.reload();
    await expect(page.getByTestId('mentor-applications-tab-approved')).toHaveClass(/bg-blue-600/);

    // Back returns to the filtered list.
    await page.goto('/admin/company-inquiries');
    await main.getByRole('button', { name: 'Closed', exact: true }).click();
    await expect(page).toHaveURL(/status=CLOSED/);
    await page.goto('/admin/audit');
    await page.goBack();
    await expect(main.getByRole('button', { name: 'Closed', exact: true })).toHaveClass(/bg-blue-600/);
  });
});
