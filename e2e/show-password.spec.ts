import { test, expect } from '@playwright/test';

test('a typed password can be shown, and sending the form hides it again', async ({ page }) => {
  await page.goto('/auth/signin');
  const field = page.locator('input[name="password"]');
  const toggle = page.getByTestId('password-toggle');
  await field.fill('SyntheticPass123!');
  await expect(field).toHaveAttribute('type', 'password');
  await toggle.click();
  await expect(field).toHaveAttribute('type', 'text');
  await expect(field).toHaveValue('SyntheticPass123!');
  // The caret did not leave the field.
  await expect(field).toBeFocused();
  await expect(toggle).toHaveText('Hide password');
  await page.locator('input[name="email"]').fill('reader@example.test');
  await page.locator('button[type="submit"]').click();
  await expect(field).toHaveAttribute('type', 'password');
});

test('each password of the sign-up is shown on its own', async ({ page }) => {
  await page.goto('/auth/register');
  await page.getByTestId('password-toggle').first().click();
  await expect(page.locator('input[name="password"]')).toHaveAttribute('type', 'text');
  await expect(page.locator('input[name="confirmPassword"]')).toHaveAttribute('type', 'password');
  // Shown, it is a text field, and still nothing the tab may remember.
  await page.locator('input[name="password"]').fill('SyntheticPass123!');
  await page.locator('input[name="fullName"]').fill('Jane Doe');
  const kept = await page.evaluate(() => JSON.stringify({ ...sessionStorage }));
  expect(kept).toContain('Jane Doe');
  expect(kept).not.toContain('SyntheticPass123!');
});
