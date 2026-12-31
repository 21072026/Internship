import { test, expect } from '@playwright/test';

// A visitor looks something up in the middle of a form and comes back (src/lib/useKeptForm.ts).
test('a half-filled demo request survives a look at another page, a reload and a language', async ({ page }) => {
  let sent: Record<string, unknown> | null = null;
  await page.route('**/api/company-inquiry', (route) => { sent = route.request().postDataJSON(); return route.fulfill({ json: { ok: true } }); });
  await page.goto('/for-companies');
  const form = page.getByTestId('company-inquiry-form');
  await form.locator('#company').fill('Acme Sales');
  await form.locator('#work-email').fill('buyer@example.test');
  await form.getByTestId('inquiry-reach').selectOption('morning');
  await form.getByTestId('inquiry-phone').fill('030 1234567');
  await form.locator('#inquiry-message').fill('Two interns from March.');
  await form.getByTestId('inquiry-consent').check();
  // The spam filter counts how long the form was open; the reload must not start that anew.
  await page.waitForTimeout(3200);
  await form.locator('#your-name').fill('Buyer');

  const filled = async () => {
    await expect(form.locator('#company')).toHaveValue('Acme Sales');
    await expect(form.locator('#your-name')).toHaveValue('Buyer');
    await expect(form.getByTestId('inquiry-reach')).toHaveValue('morning');
    await expect(form.locator('#inquiry-message')).toHaveValue('Two interns from March.');
    // A consent is given, never restored.
    await expect(form.getByTestId('inquiry-consent')).not.toBeChecked();
  };
  await page.goto('/imprint');
  await page.goto('/for-companies');
  await filled();
  await page.goto('/de/for-companies');
  await filled();
  await page.reload();
  await filled();

  await form.getByTestId('inquiry-consent').check();
  await form.locator('button[type="submit"]').click();
  await expect(page.getByTestId('company-inquiry-success')).toBeVisible();
  expect(sent).toMatchObject({ companyName: 'Acme Sales', contactName: 'Buyer', email: 'buyer@example.test', phone: '030 1234567', reach: 'morning' });
  expect((sent as unknown as { elapsedMs: number }).elapsedMs).toBeGreaterThanOrEqual(3000);
  // Sent: nothing of it stays.
  await page.reload();
  await expect(form.locator('#company')).toHaveValue('');
});

test('a sign-up keeps the name and the address, never the password', async ({ page }) => {
  await page.goto('/auth/register');
  await page.locator('input[name="fullName"]').fill('Jane Doe');
  await page.locator('input[name="email"]').fill('jane@example.test');
  await page.locator('input[name="password"]').fill('SyntheticPass123!');
  expect(await page.evaluate(() => JSON.stringify({ ...sessionStorage }))).not.toContain('SyntheticPass123!');
  await page.reload();
  await expect(page.locator('input[name="fullName"]')).toHaveValue('Jane Doe');
  await expect(page.locator('input[name="email"]')).toHaveValue('jane@example.test');
  await expect(page.locator('input[name="password"]')).toHaveValue('');
});

test('a mentor application keeps its areas of expertise too', async ({ page }) => {
  await page.goto('/apply-as-mentor');
  await page.locator('input[name="fullName"]').fill('Jane Doe');
  const expertise = page.getByLabel(/Expertise/i).first();
  await expertise.fill('Kubernetes');
  await expertise.press('Enter');
  await page.locator('textarea[name="motivation"]').fill('I like to teach.');
  await page.reload();
  await expect(page.getByText('Kubernetes', { exact: true })).toBeVisible();
  await expect(page.locator('input[name="fullName"]')).toHaveValue('Jane Doe');
  await expect(page.locator('textarea[name="motivation"]')).toHaveValue('I like to teach.');
});
