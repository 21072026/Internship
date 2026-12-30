import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { freshIp } from './helpers/rateLimit';

/**
 * The confirmation link's edges: opened twice, expired, waiting for an admin,
 * and a mail that never came. None of them may leave the person without a next step.
 */

const PASSWORD = 'VerifyEdge-Pass123!';
const emails: string[] = [];

test.afterAll(async () => {
  for (const email of emails) await cleanupByEmail(email);
  await prisma.$disconnect();
});

async function unverified(data: { pendingApproval?: boolean } = {}, expiresIn = 3_600_000) {
  const email = uniqueEmail('verify-edge');
  emails.push(email);
  const user = await seedUser(email, PASSWORD, 'MENTEE', 'Verify Edge');
  await prisma.user.update({ where: { id: user.id }, data: { emailVerified: false, isActive: false, ...data } });
  const token = randomBytes(16).toString('hex');
  await prisma.emailVerificationToken.create({ data: { token, userId: user.id, expiresAt: new Date(Date.now() + expiresIn) } });
  return { email, id: user.id, token };
}

test('the same link opened twice still says the address is confirmed', async ({ page }) => {
  const { id, token } = await unverified();
  for (let i = 0; i < 2; i++) {
    await page.goto(`/auth/verify?token=${token}`);
    await expect(page.getByRole('heading', { name: 'Email verified' })).toBeVisible();
  }
  await expect(page.getByRole('link', { name: 'Sign In' })).toHaveAttribute('href', '/auth/signin');
  // The second opening changes nothing: a deactivation in between stays.
  await prisma.user.update({ where: { id }, data: { isActive: false } });
  await page.goto(`/auth/verify?token=${token}`);
  await expect(page.getByRole('heading', { name: 'Email verified' })).toBeVisible();
  expect((await prisma.user.findUniqueOrThrow({ where: { id } })).isActive).toBe(false);
});

test('an account that waits for an admin is not promised access', async ({ page }) => {
  const { token } = await unverified({ pendingApproval: true });
  await page.goto(`/auth/verify?token=${token}`);
  await expect(page.getByText('waiting for a quick review')).toBeVisible();
  await expect(page.getByText('full access')).toHaveCount(0);
});

test('an expired link offers a new one on the spot, and a replaced one stays refused', async ({ page }) => {
  const { email, id, token } = await unverified({}, -60_000);
  await page.context().setExtraHTTPHeaders(freshIp('verify-edge expired'));
  await page.goto(`/auth/verify?token=${token}`);
  await expect(page.getByRole('heading', { name: 'Verification failed' })).toBeVisible();
  const form = page.getByTestId('resend-verification');
  await form.locator('input[name="email"]').fill(email);
  await form.getByRole('button').click();
  await expect(page.getByTestId('verification-resent')).toBeVisible();
  const fresh = await prisma.emailVerificationToken.findFirst({ where: { userId: id, used: false } });
  expect(fresh?.token).not.toBe(token);
  const replaced = await page.request.post('/api/auth/verify-email', { data: { token } });
  expect(replaced.status()).toBe(400);
});

test('after an open sign-up the mail can be asked for again without typing the address', async ({ page }) => {
  const email = uniqueEmail('verify-edge-open');
  emails.push(email);
  await page.context().setExtraHTTPHeaders(freshIp('verify-edge open'));
  await page.goto('/auth/register');
  await page.fill('input[name="fullName"]', 'Verify Edge Open');
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', PASSWORD);
  await page.fill('input[name="confirmPassword"]', PASSWORD);
  await page.check('input[name="consent"]');
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL((u) => u.pathname === '/auth/signin' && u.searchParams.get('verify') === 'true', { timeout: 20_000 });
  await expect(page.locator('input[name="email"]')).toHaveValue(email);
  const sent = page.waitForRequest((r) => r.url().endsWith('/api/auth/verify-email/resend'));
  await page.getByTestId('resend-after-signup').click();
  expect((await sent).postDataJSON()).toEqual({ email });
  await expect(page.getByText('a new link is on its way')).toBeVisible();
});

test('an open sign-up from a shared page comes back to it after the mail is confirmed', async ({ page, context }) => {
  const email = uniqueEmail('verify-edge-back');
  const mentorEmail = uniqueEmail('verify-edge-mentor');
  emails.push(email, mentorEmail);
  const mentor = await seedUser(mentorEmail, PASSWORD, 'MENTOR', 'Shared Profile Mentor');
  await prisma.user.update({ where: { id: mentor.id }, data: { publicProfile: true } });
  await page.context().setExtraHTTPHeaders(freshIp('verify-edge back'));

  // Not in the directory: the request form would refuse this mentor, so nothing is promised.
  await page.goto(`/p/${mentor.id}`);
  await expect(page.getByRole('heading', { name: 'Shared Profile Mentor' })).toBeVisible();
  await expect(page.getByTestId('public-profile-join')).toHaveCount(0);
  await prisma.userConsent.create({ data: { userId: mentor.id, type: 'MENTOR_DIRECTORY_VISIBILITY', grantedAt: new Date() } });
  await page.reload();
  const back = `/portal?mentor=${mentor.id}`;
  await page.getByTestId('public-profile-join').getByRole('link', { name: 'Create Account' }).click();
  await page.waitForURL((u) => u.pathname === '/auth/register' && u.searchParams.get('callbackUrl') === back);

  await page.fill('input[name="fullName"]', 'Verify Edge Back');
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', PASSWORD);
  await page.fill('input[name="confirmPassword"]', PASSWORD);
  await page.check('input[name="consent"]');
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL((u) => u.pathname === '/auth/signin' && u.searchParams.get('verify') === 'true' && u.searchParams.get('callbackUrl') === back, { timeout: 20_000 });

  // The mail opens in a tab of its own.
  const user = await prisma.user.findFirstOrThrow({ where: { email } });
  const token = randomBytes(16).toString('hex');
  await prisma.emailVerificationToken.create({ data: { token, userId: user.id, expiresAt: new Date(Date.now() + 3_600_000) } });
  const mail = await context.newPage();
  await mail.goto(`/auth/verify?token=${token}`);
  await expect(mail.getByRole('heading', { name: 'Email verified' })).toBeVisible();
  await mail.getByRole('link', { name: 'Sign In' }).click();
  await mail.waitForURL((u) => u.pathname === '/auth/signin');
  await mail.fill('input[name="email"]', email);
  await mail.fill('input[type="password"]', PASSWORD);
  await mail.click('button[type="submit"]');
  await mail.waitForURL((u) => u.pathname === '/portal' && u.searchParams.get('mentor') === mentor.id, { timeout: 20_000 });
});
