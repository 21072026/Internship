import { test, expect } from '@playwright/test';

const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@example.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'ChangeMe123!';

test('unauthenticated access to /admin redirects to sign in', { tag: '@smoke' }, async ({ page }) => {
  await page.goto('/admin');
  await page.waitForURL((u) => u.pathname.includes('/auth/signin'), { timeout: 15_000 });
  await expect(page.locator('input[type="password"]')).toBeVisible();
});

test('wrong credentials keep the user on the sign-in page', { tag: '@smoke' }, async ({ page }) => {
  await page.goto('/auth/signin');
  await page.fill('input[type="email"], input[name="email"]', 'nobody@e2e.local');
  await page.fill('input[type="password"]', 'wrong-password-123');
  await page.click('button[type="submit"]');
  await page.waitForTimeout(3000);
  expect(page.url()).toContain('/auth/signin');
});

test('authenticated admin sees a Sign Out control', { tag: '@smoke' }, async ({ page }) => {
  await page.goto('/auth/signin');
  await page.fill('input[type="email"], input[name="email"]', ADMIN_EMAIL);
  await page.fill('input[type="password"]', ADMIN_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.includes('/auth/signin'), { timeout: 20_000 });
  await page.goto('/admin');
  // Sign Out now lives inside the account menu (open it first).
  await page.locator('button[aria-haspopup="menu"]').click();
  await expect(page.getByRole('menuitem', { name: /sign out/i })).toBeVisible();
});

test('the admin menu leads to the invite page', { tag: '@smoke' }, async ({ page }) => {
  await page.goto('/auth/signin');
  await page.fill('input[type="email"], input[name="email"]', ADMIN_EMAIL);
  await page.fill('input[type="password"]', ADMIN_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.includes('/auth/signin'), { timeout: 20_000 });
  await page.goto('/admin');
  // The invite page is a tab of the "Users & access" section (#4138).
  await page.getByTestId('nav-family-access').click();
  const inviteLink = page.getByTestId('admin-section-tabs').getByRole('link', { name: 'Send Invitation', exact: true });
  await expect(inviteLink).toBeVisible();
  await inviteLink.click();
  await page.waitForURL((u) => u.pathname.includes('/admin/invite'), { timeout: 15_000 });
  await expect(page.locator('input[type="email"]')).toBeVisible();
});

test('the sign-in page does not welcome somebody back who has only just registered', async ({ page }) => {
  const heading = page.getByRole('heading', { level: 1 });
  for (const [query, title] of [
    ['?verify=true', 'Almost there'],
    ['?pending=true', 'Registration received'],
    ['?registered=true', 'Account created'],
    ['?verify=true&error=sso_failed', 'Welcome back'],
    ['', 'Welcome back'],
  ]) {
    await page.goto(`/auth/signin${query}`);
    await expect(heading).toHaveText(title);
  }
});

test('a refused sign-in is explained in the language of the page', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'de-DE' });
  const page = await context.newPage();
  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"]', 'nobody-de@e2e.local');
    await page.fill('input[type="password"]', 'wrong-password-123');
    await page.click('button[type="submit"]');
    await expect(page.getByText('E-Mail-Adresse oder Passwort stimmt nicht.')).toBeVisible();
  } finally {
    await context.close();
  }
});
