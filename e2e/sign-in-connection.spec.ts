import { test, expect } from '@playwright/test';

// A sign-in that the network swallowed: NextAuth's signIn() leaves for its own error
// page when the provider list cannot be read, and throws when the request itself is
// lost, which left the button spinning. The API is answered here; no account exists.

const lost = [
  { what: 'the first request', url: '**/api/auth/providers' },
  { what: 'the sign-in request', url: '**/api/auth/callback/credentials*' },
];

for (const { what, url } of lost) {
  test(`the sign-in form says so when ${what} is lost, and can be sent again`, async ({ page }) => {
    await page.goto('/auth/signin');
    await page.locator('input[name="email"]').fill('reader@example.test');
    await page.locator('input[name="password"]').fill('SyntheticPass123!');
    await page.route(url, (route) => route.abort());
    const submit = page.locator('button[type="submit"]');
    await submit.click();
    await expect(page.getByText('No connection')).toBeVisible();
    await expect(page).toHaveURL(/\/auth\/signin/);
    await expect(submit).toBeEnabled();

    await page.unroute(url);
    await submit.click();
    await expect(page.getByText('No connection')).toHaveCount(0);
    await expect(page.getByText(/incorrect|invalid|wrong|does not match/i).first()).toBeVisible();
  });
}

test('a sign-in link that could not be redeemed is not a dead link', async ({ page }) => {
  await page.route('**/api/auth/callback/magic*', (route) => route.abort());
  await page.goto('/auth/magic/complete?token=not-a-real-token');
  const retry = page.getByTestId('magic-link-unreached');
  await expect(retry).toContainText('No connection');
  await expect(page.getByTestId('magic-link-failed')).toHaveCount(0);

  await page.unroute('**/api/auth/callback/magic*');
  await retry.getByRole('button').click();
  await expect(page.getByTestId('magic-link-failed')).toBeVisible();
});

test('a server that does not answer is not a wrong password', async ({ page }) => {
  await page.goto('/auth/signin');
  await page.locator('input[name="email"]').fill('reader@example.test');
  await page.locator('input[name="password"]').fill('SyntheticPass123!');
  await page.route('**/api/auth/providers', (route) => route.fulfill({ status: 502, contentType: 'text/html', body: '<html>Bad gateway</html>' }));
  await page.locator('button[type="submit"]').click();
  await expect(page.getByText('temporarily unavailable')).toBeVisible();
});

test('a browser that keeps no cookies is told so, instead of an emptied form', async ({ page, context }) => {
  // The server's cookies never arrive, as with "block all cookies".
  await page.route('**/api/auth/**', async (route) => {
    const response = await route.fetch();
    const headers = response.headers();
    delete headers['set-cookie'];
    await context.clearCookies();
    await route.fulfill({ response, headers });
  });
  await page.goto('/auth/signin');
  await page.locator('input[name="email"]').fill('reader@example.test');
  await page.locator('input[name="password"]').fill('SyntheticPass123!');
  await page.locator('button[type="submit"]').click();
  await expect(page.getByText('does not store cookies')).toBeVisible();
  await expect(page.locator('input[name="email"]')).toHaveValue('reader@example.test');
});
