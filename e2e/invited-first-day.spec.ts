import { test, expect, type Page } from '@playwright/test';
import crypto from 'node:crypto';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { putOnWorld } from './helpers/tenants';
import { freshIp } from './helpers/rateLimit';

/**
 * The invited person's first minutes: the invitation page says who invites and
 * as what, asks for nothing the invitation already answers, and the account just
 * created opens without typing the password a second time.
 */

const PASSWORD = 'FirstDay-Pass123!';
const orgIds: string[] = [];
const emails: string[] = [];

test.afterAll(async () => {
  for (const email of emails) await cleanupByEmail(email);
  await prisma.invitationToken.deleteMany({ where: { orgId: { in: orgIds } } });
  await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
  await prisma.$disconnect();
});

async function invite(vertical: 'INTERNSHIP' | 'MARKETING', role: 'MENTOR' | 'MENTEE' | 'COMPANY', opts: { bound?: boolean } = {}) {
  const stamp = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const org = await prisma.organization.create({ data: { name: `Acme First Day ${stamp}`, slug: `first-day-${stamp}`, vertical } });
  orgIds.push(org.id);
  const email = uniqueEmail('first-day');
  emails.push(email);
  const token = crypto.randomBytes(24).toString('hex');
  await prisma.invitationToken.create({
    data: { token, role, orgId: org.id, email: opts.bound === false ? null : email, expiresAt: new Date(Date.now() + 86_400_000) },
  });
  return { org, email, token };
}

async function fillAndSubmit(page: Page, email?: string) {
  await page.fill('input[name="fullName"]', 'First Day Person');
  if (email) await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', PASSWORD);
  await page.fill('input[name="confirmPassword"]', PASSWORD);
  await page.check('input[name="consent"]');
  await page.locator('form button[type="submit"]').click();
}

test('an invited mentor reads who invites, sees no token field and lands signed in', async ({ page }) => {
  const { org, email, token } = await invite('INTERNSHIP', 'MENTOR');
  await page.context().setExtraHTTPHeaders(freshIp('first-day mentor'));
  await page.goto(`/auth/register?token=${token}`);
  await expect(page.getByTestId('register-subtitle')).toHaveText(`${org.name} invited you to join as a mentor.`);
  await expect(page.locator('input[name="token"]')).toHaveCount(0);
  await expect(page.getByTestId('have-invite-toggle')).toHaveCount(0);
  await expect(page.getByTestId('apply-as-mentor-link')).toHaveCount(0);
  await expect(page.locator('input[name="email"]')).toHaveValue(email);
  await fillAndSubmit(page);
  // A mentor's very first dashboard visit opens the wizard (#911).
  await page.waitForURL((u) => u.pathname === '/onboarding', { timeout: 20_000 });
  expect(await prisma.user.findFirst({ where: { email }, select: { role: true, orgId: true } })).toEqual({ role: 'MENTOR', orgId: org.id });
  await page.goto('/mentor');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Welcome, First Day Person');
});

test('a company invitation names the company it opens, and only one of its own organization', async ({ page }) => {
  const { org, token } = await invite('INTERNSHIP', 'COMPANY');
  const own = await prisma.company.create({ data: { name: 'Acme Workshop', orgId: org.id } });
  const other = await prisma.company.create({ data: { name: 'Elsewhere Ltd' } });
  try {
    await prisma.invitationToken.update({ where: { token }, data: { companyId: own.id } });
    await page.goto(`/auth/register?token=${token}`);
    await expect(page.getByTestId('register-subtitle')).toHaveText(`${org.name} sent an invitation to the Acme Workshop account.`);
    await prisma.invitationToken.update({ where: { token }, data: { companyId: other.id } });
    await page.reload();
    await expect(page.getByTestId('register-subtitle')).toHaveText(`${org.name} invited you to join as a company contact.`);
  } finally {
    await prisma.company.deleteMany({ where: { id: { in: [own.id, other.id] } } });
  }
});

test('an invited sales rep is addressed as one and lands on the sales desk', async ({ page }) => {
  const { org, token } = await invite('MARKETING', 'MENTOR');
  await putOnWorld(page, 'MARKETING');
  await page.goto(`/auth/register?token=${token}`);
  await expect(page.getByTestId('register-subtitle')).toHaveText(`${org.name} invited you to join as a sales rep.`);
  await expect(page.locator('input[name="email"]')).not.toHaveValue('');
  await fillAndSubmit(page);
  await page.waitForURL((u) => u.pathname.startsWith('/sales'), { timeout: 20_000 });
});

test('a link without an address does not claim the e-mail has to match one', async ({ page }) => {
  const { token } = await invite('INTERNSHIP', 'MENTEE', { bound: false });
  await page.goto(`/auth/register?token=${token}`);
  await expect(page.getByTestId('register-subtitle')).toContainText('as a mentee');
  await expect(page.getByText('Must match the email the invitation was sent to')).toHaveCount(0);
});

test('a dead invitation looks like no invitation', async ({ page }) => {
  const { org, token } = await invite('INTERNSHIP', 'MENTOR');
  await prisma.invitationToken.update({ where: { token }, data: { revokedAt: new Date() } });
  await page.goto(`/auth/register?token=${token}`);
  await expect(page.getByTestId('register-subtitle')).toHaveText('Sign up as a mentee — no invitation needed');
  await expect(page.getByText(org.name)).toHaveCount(0);
});

test('a refused sign-in after registering leaves the address on the sign-in page', async ({ page }) => {
  const { email, token } = await invite('INTERNSHIP', 'MENTEE');
  await page.context().setExtraHTTPHeaders(freshIp('first-day refused'));
  // The credentials door says no, as it would for an account behind SSO.
  await page.route('**/api/auth/callback/credentials**', (route) =>
    route.fulfill({ status: 401, json: { url: 'http://localhost:3000/auth/signin?error=SSO_REQUIRED' } }));
  await page.goto(`/auth/register?token=${token}`);
  await expect(page.locator('input[name="email"]')).toHaveValue(email);
  await fillAndSubmit(page);
  await page.waitForURL((u) => u.pathname === '/auth/signin' && u.searchParams.get('registered') === 'true', { timeout: 20_000 });
  await expect(page.locator('input[name="email"]')).toHaveValue(email);
  expect(page.url()).not.toContain(encodeURIComponent(email));
});

test('somebody else\'s session in the browser is not replaced by the new account', async ({ page }) => {
  const { email, token } = await invite('INTERNSHIP', 'MENTEE');
  const adminEmail = uniqueEmail('first-day-admin');
  emails.push(adminEmail);
  await seedUser(adminEmail, PASSWORD, 'ADMIN', 'First Day Admin');
  await page.context().setExtraHTTPHeaders(freshIp('first-day other session'));
  await page.goto('/auth/signin');
  await page.fill('input[name="email"]', adminEmail);
  await page.fill('input[type="password"]', PASSWORD);
  await page.locator('form button[type="submit"]').first().click();
  await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });
  await page.goto(`/auth/register?token=${token}`);
  await expect(page.locator('input[name="email"]')).toHaveValue(email);
  await fillAndSubmit(page);
  await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });
  const session = await (await page.request.get('/api/auth/session')).json();
  expect(session.user.email).toBe(adminEmail);
});

test('the company-visibility card fits a phone in German', async ({ page }) => {
  const email = uniqueEmail('first-day-phone');
  emails.push(email);
  await seedUser(email, PASSWORD, 'MENTEE', 'First Day Phone');
  await page.context().setExtraHTTPHeaders(freshIp('first-day phone'));
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/auth/signin');
  await page.context().addCookies([{ name: 'locale', value: 'de', url: page.url() }]);
  await page.fill('input[name="email"]', email);
  await page.fill('input[type="password"]', PASSWORD);
  await page.locator('form button[type="submit"]').first().click();
  await page.waitForURL((u) => u.pathname.startsWith('/portal'), { timeout: 20_000 });
  const card = page.getByTestId('visibility-nudge');
  const link = card.getByRole('link');
  await expect(link).toBeVisible();
  const [outer, inner] = [await card.boundingBox(), await link.boundingBox()];
  expect(inner!.x + inner!.width).toBeLessThanOrEqual(outer!.x + outer!.width);
});
