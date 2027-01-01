import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, seedUser, uniqueEmail } from './helpers/db';
import { openNewItem } from './helpers/newItem';

const PASSWORD = 'LateAnswers123!';

// #4890: a slow answer to an earlier choice replaced the newer one on screen,
// and a request that failed looked like "nothing here".
test.describe('An admin screen shows the answer to the last question', () => {
  test.use({ serviceWorkers: 'block' });
  const admin = uniqueEmail('late-answers');
  test.beforeAll(async () => { await seedUser(admin, PASSWORD, 'ADMIN', 'Late Answers Admin'); });
  test.afterAll(async () => { await cleanupByEmail(admin); });

  test('the slow answer to an older filter is dropped', async ({ page }) => {
    test.setTimeout(90_000);
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    const skill = (label: string) => ({ id: label, key: label, labelEn: label, labelTr: label, labelDe: label, category: null, status: 'ACTIVE', mergedIntoId: null, mergedIntoLabel: null, usageUsers: 0, usageRequisitions: 0, aliases: [], edges: [] });
    let oldAnswered = false;
    await page.route('**/api/admin/skills?*', async (route) => {
      const old = new URL(route.request().url()).searchParams.get('q') === 'old';
      if (old) await new Promise((r) => setTimeout(r, 2500));
      const label = old ? 'Answer to old' : 'Answer to new';
      await route.fulfill({ json: { skills: [skill(label)], total: 1, orgTotal: 1, limit: 100 } }).catch(() => {});
      if (old) oldAnswered = true;
    });
    await page.goto('/admin/skills');
    const search = page.getByTestId('skill-admin-search');
    const asked = page.waitForRequest((r) => r.url().includes('q=old'));
    await search.fill('old');
    await asked;
    await search.fill('new');
    const main = page.locator('main');
    await expect(main.getByText('Answer to new').first()).toBeVisible();
    await expect.poll(() => oldAnswered).toBe(true);
    await page.waitForTimeout(300);
    await expect(main.getByText('Answer to old')).toHaveCount(0);
  });

  test('a duplicate scan that failed is not "no duplicates"', async ({ page }) => {
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    let down = true;
    await page.route('**/api/**', (route) => (down && /duplicates/.test(route.request().url()) ? route.fulfill({ status: 500, json: {} }) : route.fallback()));
    await page.goto('/admin/duplicates');
    await expect(page.getByTestId('duplicates-load-error')).toBeVisible();
    down = false;
    await page.getByTestId('duplicates-load-error-retry').click();
    await expect(page.getByTestId('duplicates-load-error')).toHaveCount(0);
  });

  test('a refused cohort says so', async ({ page }) => {
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    await page.route('**/api/cohorts', (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 500, json: { error: 'down' } }) : route.fallback()));
    await page.goto('/admin/cohorts');
    const main = page.locator('main');
    await openNewItem(page);
    await main.locator('form input').first().fill('Autumn');
    await main.locator('form button[type="submit"]').click();
    await expect(page.getByTestId('cohort-clone-notice')).toBeVisible();
    // What was typed is still there.
    await expect(main.locator('form input').first()).toHaveValue('Autumn');
  });
});
