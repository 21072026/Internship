import { test, expect } from '@playwright/test';
import { E2E_MARKETING_HOST } from './helpers/marketingHost';

// The marketing product's free calculator (src/lib/leadCalculator.ts).
test.describe('on the marketing host', () => {
  test.use({ extraHTTPHeaders: { 'x-forwarded-host': E2E_MARKETING_HOST, 'x-forwarded-proto': 'https' } });

  test('works back from the target, understands 40.000, and shares the figures by address', async ({ page }) => {
    await page.goto('/de/lead-calculator');
    await expect(page.getByRole('heading', { level: 1, name: 'Wie viele Leads brauchen Sie?' })).toBeVisible();
    await expect(page.getByTestId('lead-calc-leads')).toHaveText('272');

    await page.getByTestId('lead-calc-target').fill('40.000');
    await expect(page.getByTestId('lead-calc-leads')).toHaveText('536');
    await expect(page).toHaveURL(/\/de\/lead-calculator\?target=40000&value=2000/);
    await page.reload();
    await expect(page.getByTestId('lead-calc-target')).toHaveValue('40000');
    await expect(page.getByTestId('lead-calc-leads')).toHaveText('536');

    await page.getByTestId('lead-calc-won').fill('0');
    await expect(page.getByTestId('lead-calc-result')).toContainText('Eine Quote ist höchstens 100.');
  });

  test('the footer lists it', async ({ page }) => {
    await page.goto('/pricing');
    await expect(page.locator('footer').getByRole('link', { name: 'Lead calculator' })).toHaveAttribute('href', '/lead-calculator');
  });
});

test('the internship product has no lead calculator', async ({ request }) => {
  expect((await request.get('/lead-calculator')).status()).toBe(404);
});

test('the ROI calculator reads 20.000 as twenty thousand', async ({ page }) => {
  await page.goto('/roi-calculator');
  for (const [field, value] of [['internsPerYear', '10'], ['currentConversion', '10'], ['targetConversion', '20'], ['unfilledRoleCost', '0'], ['costPerHire', '20,000']]) {
    await page.getByTestId(`roi-calc-input-${field}`).fill(value);
  }
  await expect(page.getByTestId('roi-calc-result')).toContainText('20,000');
});
