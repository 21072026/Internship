import { test, expect } from '@playwright/test';

/** A single sign-on that did not go through says so: the sign-in page used to open as if nothing had happened. */

test('an unknown organization code is said, with the way back to the code', async ({ page }) => {
  await page.goto('/auth/sso');
  await page.getByLabel('Organisation code').fill('no-such-organization');
  await page.getByTestId('sso-continue').click();
  await page.waitForURL((u) => u.pathname === '/auth/signin' && u.search === '?error=sso_unavailable');
  const box = page.getByTestId('signin-error');
  await expect(box).toContainText('no single sign-on for that code');
  await box.getByTestId('sso-required-link').click();
  await page.waitForURL((u) => u.pathname === '/auth/sso');
});

test('a broken-off or refused sign-on has its own sentence, and an unknown code is never printed', async ({ page }) => {
  for (const [code, sentence] of [
    ['sso_failed', 'Single sign-on did not go through'],
    ['sso_conflict', 'could not open an account for your address'],
    ['Whatever-Text', 'Could not complete sign-in'],
  ]) {
    await page.goto(`/auth/signin?error=${code}`);
    await expect(page.getByTestId('signin-error')).toContainText(sentence);
    await expect(page.getByText(code, { exact: false })).toHaveCount(0);
  }
});
