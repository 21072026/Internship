import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { PRIVACY_POLICY_VERSION } from '../src/lib/privacy';
import { createPasswordResetToken } from '../src/lib/passwordReset';

/** What stands behind the "set your password" and the confirmation mail: the product, not another form. */

const CHOSEN = 'FirstChosen-Pass456!';
const emails: string[] = [];

test.afterAll(async () => {
  for (const email of emails) await cleanupByEmail(email);
  await prisma.$disconnect();
});

async function account(role: 'MENTEE' | 'MENTOR' = 'MENTEE') {
  const email = uniqueEmail('first-password');
  emails.push(email);
  const user = await seedUser(email, 'Unknown-To-Owner123!', role, 'First Password');
  return { email, id: user.id };
}

async function choosePassword(page: import('@playwright/test').Page, token: string, button: string) {
  await page.goto(`/auth/reset?token=${token}`);
  await page.getByLabel(/New password/).fill(CHOSEN);
  await page.getByLabel(/Confirm Password/i).fill(CHOSEN);
  // An account somebody else opened: its owner accepts the privacy notice here.
  const consent = page.getByTestId('reset-consent');
  if (button === 'Save password') {
    await page.getByRole('button', { name: button }).click();
    await expect(page.getByText('You must accept the privacy and terms to continue.')).toBeVisible();
    await consent.check();
  } else {
    await expect(consent).toHaveCount(0);
  }
  await page.getByRole('button', { name: button }).click();
}

test('the first password opens the product without asking for it again', async ({ page }) => {
  const { id } = await account();
  await choosePassword(page, await createPasswordResetToken(id, 'SET_INITIAL'), 'Save password');
  await page.waitForURL((u) => u.pathname.startsWith('/portal'), { timeout: 20_000 });
  // The session stands: choosing the password revoked only what was open before.
  await page.reload();
  expect(new URL(page.url()).pathname).toMatch(/^\/portal/);
  // On record like a registration's, so the retention review sees the person.
  const user = await prisma.user.findUniqueOrThrow({ where: { id }, select: { consentAt: true, consents: { where: { type: 'PRIVACY_POLICY' } } } });
  expect(user.consentAt).not.toBeNull();
  expect(user.consents.map((c) => c.version)).toEqual([PRIVACY_POLICY_VERSION]);
});

test('with two-factor sign-in on, a first password still ends on the sign-in page', async ({ page }) => {
  const { id, email } = await account();
  await prisma.user.update({ where: { id }, data: { twoFactorEnabled: true, twoFactorSecret: 'JBSWY3DPEHPK3PXP' } });
  await choosePassword(page, await createPasswordResetToken(id, 'SET_INITIAL'), 'Save password');
  await page.waitForURL((u) => u.pathname === '/auth/signin', { timeout: 20_000 });
  await expect(page.locator('input[name="email"]')).toHaveValue(email);
});

test('a reset password is confirmed on the sign-in page, with the address filled in', async ({ page }) => {
  const { id, email } = await account();
  await choosePassword(page, await createPasswordResetToken(id, 'RESET'), 'Update password');
  await page.waitForURL((u) => u.pathname === '/auth/signin', { timeout: 20_000 });
  await expect(page.getByText('Your new password is saved.')).toBeVisible();
  await expect(page.locator('input[name="email"]')).toHaveValue(email);
});

test('an organization with enforced single sign-on is not sent round for another link', async ({ page }) => {
  await page.route(/\/api\/auth\/reset\?/, (route) => route.fulfill({ json: { valid: false, code: 'sso_required' } }));
  await page.goto('/auth/reset?token=anything');
  await expect(page.getByTestId('reset-sso-required')).toBeVisible();
  await expect(page.getByTestId('reset-request-new')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Continue with single sign-on' })).toHaveAttribute('href', '/auth/sso');
});

test('a confirmation that got no answer is tried again, not called invalid', async ({ page }) => {
  const { id, email } = await account();
  await prisma.user.update({ where: { id }, data: { emailVerified: false, isActive: false } });
  const token = randomBytes(16).toString('hex');
  await prisma.emailVerificationToken.create({ data: { token, userId: id, expiresAt: new Date(Date.now() + 3_600_000) } });
  await page.route('**/api/auth/verify-email', (route) => route.abort());
  await page.goto(`/auth/verify?token=${token}`);
  await expect(page.getByTestId('verify-unreached')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Verification failed' })).toHaveCount(0);
  await page.unroute('**/api/auth/verify-email');
  await page.getByTestId('verify-unreached-retry').click();
  await expect(page.getByRole('heading', { name: 'Email verified' })).toBeVisible();
  await page.getByRole('link', { name: 'Sign In' }).click();
  await expect(page.locator('input[name="email"]')).toHaveValue(email);
});

for (const [link, path, api] of [
  ['Forgot password?', '/auth/forgot', '**/api/auth/forgot'],
  ['Email me a sign-in link', '/auth/magic', '**/api/auth/magic-link'],
] as const) {
  test(`${path} takes the address from the sign-in page and claims no mail it did not ask for`, async ({ page }) => {
    await page.goto('/auth/signin');
    await page.locator('input[name="email"]').fill('typed.once@walk.example.test');
    await page.getByRole('link', { name: link }).click();
    await page.waitForURL((u) => u.pathname === path);
    const field = page.locator('input[type="email"]');
    await expect(field).toHaveValue('typed.once@walk.example.test');

    await page.route(api, (route) => route.abort('internetdisconnected'));
    await page.locator('form button[type="submit"]').click();
    await expect(page.locator('form').getByText(/connection/i)).toBeVisible();
    await page.unroute(api);
    await page.route(api, (route) => route.fulfill({ status: 429, json: { error: 'Too many requests' } }));
    await page.locator('form button[type="submit"]').click();
    await expect(page.locator('form').getByText(/too many/i)).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(path);
  });
}
