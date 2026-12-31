import { test, expect } from '@playwright/test';
import { freshIp } from './helpers/rateLimit';

// Every "we have sent you a mail" screen reads the typed address back and leads to
// the form to correct it: these answers may not say whether the address is known, so
// a typo was only noticed by waiting for a mail that never came. The API is answered here.

const TYPO = 'reader@exmaple.test';

test.beforeEach(async ({ page }) => {
  await page.setExtraHTTPHeaders(freshIp('address-check'));
  await page.route(/\/api\/(auth\/(forgot|magic-link)|subscribe|mentor-applications)$/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
});

test('the password reset confirmation leads back to the filled field', async ({ page }) => {
  await page.goto('/auth/forgot');
  await page.getByLabel('Email').fill(TYPO);
  await page.locator('button[type="submit"]').click();
  const check = page.getByTestId('mail-sent-note');
  await expect(check).toContainText(TYPO);
  await expect(check).toContainText('spam folder');
  await check.getByTestId('mail-sent-resend').click();
  await expect(check.getByTestId('mail-sent-again')).toBeVisible();
  await check.getByTestId('mail-sent-correct').click();
  await expect(page.getByLabel('Email')).toHaveValue(TYPO);
});

test('the sign-in link confirmation knows the address, and only in this tab', async ({ page }) => {
  await page.goto('/auth/magic');
  await page.getByLabel('Email').fill(TYPO);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/\/auth\/magic\/sent$/);
  const check = page.getByTestId('mail-sent-note');
  await expect(check).toContainText(TYPO);
  await check.getByTestId('mail-sent-correct').click();
  await page.waitForURL(/\/auth\/magic$/);
  await expect(page.getByLabel('Email')).toHaveValue(TYPO);

  await page.goto('/auth/magic/sent');
  await expect(page.getByTestId('magic-link-sent')).toBeVisible();
  await expect(check).toHaveCount(0);
});

test('the product-news receipt leads back to the form', async ({ page }) => {
  await page.goto('/');
  const signup = page.getByTestId('interest-signup');
  await signup.locator('summary').click();
  await signup.locator('input[type="email"]').fill(TYPO);
  await signup.locator('input[name="consent"]').check();
  await signup.getByRole('button', { name: 'Keep me posted' }).click();
  await expect(signup.getByTestId('mail-sent-note')).toContainText(TYPO);
  await signup.getByTestId('mail-sent-correct').click();
  await expect(signup.locator('input[type="email"]')).toHaveValue(TYPO);
});

test('the privacy policy opened from a form leaves what was typed', async ({ page, context }) => {
  await page.goto('/for-companies');
  const form = page.getByTestId('company-inquiry-form');
  await form.locator('#company').fill('Acme Sales');
  const [policy] = await Promise.all([context.waitForEvent('page'), form.getByRole('link', { name: 'opens in a new tab' }).first().click()]);
  await expect(policy).toHaveURL(/\/privacy$/);
  await policy.close();
  await expect(form.locator('#company')).toHaveValue('Acme Sales');
  // The link sits in the checkbox's label; following it does not tick the box.
  await expect(form.getByTestId('inquiry-consent')).not.toBeChecked();
});
