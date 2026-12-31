import { test, expect } from '@playwright/test';
import { E2E_MARKETING_HOST } from './helpers/marketingHost';

// /integrations (src/lib/integrationsPage.ts): one page, each product its own list.
test('names what connects, what is on request and what is missing', async ({ page }) => {
  await page.goto('/de/integrations');
  await expect(page.getByRole('heading', { level: 1, name: 'Womit es zusammenarbeitet' })).toBeVisible();
  await expect(page.getByTestId('integration-rosterFeed')).toBeVisible();
  await expect(page.getByTestId('integration-klaviyo')).toHaveCount(0);
  // Never "on request": it needs no provider's credentials.
  await expect(page.getByTestId('integration-spreadsheet')).not.toContainText('Auf Anfrage');
  await expect(page.getByTestId('integrations-missing')).toContainText('SCIM');
  await expect(page.getByTestId('integration-api').getByRole('link')).toHaveAttribute('href', '/de/developers');
  await expect(page.locator('footer').getByRole('link', { name: 'Integrationen' })).toHaveAttribute('href', '/de/integrations');
});

test('fits a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/de/integrations');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test.describe('on the marketing host', () => {
  test.use({ extraHTTPHeaders: { 'x-forwarded-host': E2E_MARKETING_HOST, 'x-forwarded-proto': 'https' } });

  test('lists the sales connections and no roster', async ({ page }) => {
    await page.goto('/integrations');
    await expect(page.getByTestId('integration-klaviyo')).toBeVisible();
    await expect(page.getByTestId('integration-bcc')).toBeVisible();
    await expect(page.getByTestId('integration-rosterFeed')).toHaveCount(0);
    await expect(page.getByTestId('integrations').getByRole('link', { name: 'Contact' })).toHaveAttribute('href', '/imprint');
  });
});
