import { test, expect } from '@playwright/test';

// A mistyped domain gets an offer that one click takes; it never blocks, and typing on removes it.
test('a mistyped e-mail domain is offered corrected', async ({ page }) => {
  await page.goto('/auth/register');
  const email = page.locator('input[type="email"]').first();
  const offer = page.getByTestId('email-suggestion');
  await email.fill('jane@gmial.com');
  await expect(offer).toContainText('jane@gmail.com');
  await offer.getByRole('button').click();
  await expect(email).toHaveValue('jane@gmail.com');
  await expect(email).toBeFocused();
  await expect(offer).toHaveCount(0);
});

test('the company form takes the offer too', async ({ page }) => {
  await page.goto('/for-companies');
  const email = page.locator('#work-email');
  await email.fill('jane@outlok.com');
  await page.getByTestId('email-suggestion').getByRole('button').click();
  await expect(email).toHaveValue('jane@outlook.com');
});
