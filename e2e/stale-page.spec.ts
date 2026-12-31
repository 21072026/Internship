import { test, expect, type Page } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, seedUser, uniqueEmail } from './helpers/db';

// A page that stays open while a new version goes live: the server answers 404
// for every part of the old build the page has not loaded yet. The next document
// (a reload) belongs to the new version and gets its parts.

test.use({ serviceWorkers: 'block' });

async function newVersionGoesLive(page: Page) {
  let old = true;
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) old = false;
  });
  let missing = 0;
  await page.route('**/_next/static/chunks/**', (route) => {
    if (!old) return route.continue();
    missing += 1;
    return route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' });
  });
  return { missing: () => missing, reloaded: () => !old };
}

test('a sent enquiry keeps its receipt when a part of the page is gone', async ({ page }) => {
  await page.route('**/api/company-inquiry', (route) => route.fulfill({ json: { ok: true, callToken: 'synthetic-token' } }));
  await page.goto('/for-companies');
  const live = await newVersionGoesLive(page);
  await page.fill('#company', 'Acme Sales');
  await page.fill('#your-name', 'Buyer');
  await page.fill('#work-email', 'buyer@example.com');
  await page.getByTestId('inquiry-consent').check();
  await page.getByTestId('company-inquiry-form').locator('button[type="submit"]').click();
  await expect(page.getByTestId('company-inquiry-success')).toBeVisible();
  await expect.poll(live.missing).toBeGreaterThan(0);
  // The refused part reaches React a moment after its answer.
  await page.waitForTimeout(700);
  await expect(page.getByTestId('company-inquiry-success')).toBeVisible();
  await expect(page.getByTestId('global-error')).toHaveCount(0);
  expect(live.reloaded()).toBe(false);
});

test.describe('signed in', () => {
  const email = uniqueEmail('stale-page');
  test.beforeAll(() => seedUser(email, 'StalePage123!', 'MENTOR', 'Stale Page Mentor'));
  test.afterAll(() => cleanupByEmail(email));

  test('the next page opens after a deploy, and an action that lost its code says so', async ({ page }) => {
    await signInAndSettle(page, email, 'StalePage123!', '/mentor');
    await newVersionGoesLive(page);
    await page.evaluate(() => {
      const link = document.querySelector<HTMLAnchorElement>('a[href="/mentor/analytics"], a[href="/mentor/interactions"], a[href="/mentor/calendar"]')!;
      link.click();
    });
    await expect(page).toHaveURL(/\/mentor\/(analytics|interactions|calendar)$/);
    await expect(page.locator('main h1').first()).toBeVisible();
    await expect(page.getByTestId('route-error-boundary')).toHaveCount(0);

    // What webpack throws from a click handler that loads its code late.
    await page.evaluate(() => {
      const error = new Error('Loading chunk 123 failed.');
      error.name = 'ChunkLoadError';
      void Promise.reject(error);
    });
    await expect(page.getByTestId('toast-stack')).toContainText('Reload');
  });
});
