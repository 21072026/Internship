import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail, setDefaultOrgSetting } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';
import { linkTokenFor } from './helpers/mailedToken';

test.afterAll(async () => {
  await prisma.$disconnect();
});

// #589: token-less self-registration is the mentee intake — it creates a MENTEE,
// unverified and inactive. What lets that account in is the emailed link: with
// the `selfRegistration` setting on its default 'auto', verifying the address
// activates the account, so the front door is open without an admin in the loop.
test('self-registration opens the account once the email is verified', { tag: '@smoke' }, async ({ page }) => {
  const email = uniqueEmail('selfmentee');
  const password = 'MenteeSignup123!';

  try {
    await page.goto('/auth/register');
    await page.fill('input[name="fullName"]', 'Self Signup Mentee');
    await page.fill('input[name="email"]', email);
    await page.fill('input[name="password"]', password);
    await page.fill('input[name="confirmPassword"]', password);
    await page.check('input[name="consent"]');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.includes('/auth/signin'), { timeout: 20_000 });

    // Created as a MENTEE, inactive and unverified — the address is unproven.
    const user = await prisma.user.findFirst({ where: { email } });
    expect(user?.role).toBe('MENTEE');
    expect(user?.isActive).toBe(false);
    expect(user?.emailVerified).toBe(false);
    expect(user?.pendingApproval).toBe(false);

    // Sign-in is refused while the address is unproven.
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', password);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/auth\/signin/);

    // Clicking the link from the verification email is the whole approval step.
    const token = await prisma.emailVerificationToken.findFirst({
      where: { userId: user!.id, used: false },
      orderBy: { createdAt: 'desc' },
    });
    expect(token).not.toBeNull();
    const res = await page.request.post('/api/auth/verify-email', { data: { token: await linkTokenFor('emailVerificationToken', token!.id) } });
    expect(res.ok()).toBeTruthy();

    const verified = await prisma.user.findFirst({ where: { email } });
    expect(verified?.emailVerified).toBe(true);
    expect(verified?.isActive).toBe(true);

    await page.context().clearCookies();
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', password);
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/portal'), { timeout: 20_000 });
  } finally {
    await cleanupByEmail(email);
  }
});

// The escape hatch: with `selfRegistration = manual` the same flow parks the
// account for an admin, and verifying the address must NOT let it in.
test('manual mode parks a self-registration for an admin', async ({ page }) => {
  const email = uniqueEmail('manualmentee');
  const adminEmail = uniqueEmail('manualadmin');
  const password = 'MenteeSignup123!';

  await setDefaultOrgSetting('selfRegistration', 'manual');

  try {
    await page.goto('/auth/register');
    await page.fill('input[name="fullName"]', 'Manual Mode Mentee');
    await page.fill('input[name="email"]', email);
    await page.fill('input[name="password"]', password);
    await page.fill('input[name="confirmPassword"]', password);
    await page.check('input[name="consent"]');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.includes('/auth/signin'), { timeout: 20_000 });

    const user = await prisma.user.findFirst({ where: { email } });
    expect(user?.isActive).toBe(false);
    expect(user?.pendingApproval).toBe(true);

    const token = await prisma.emailVerificationToken.findFirst({
      where: { userId: user!.id, used: false },
      orderBy: { createdAt: 'desc' },
    });
    const res = await page.request.post('/api/auth/verify-email', { data: { token: await linkTokenFor('emailVerificationToken', token!.id) } });
    expect(res.ok()).toBeTruthy();

    // Verified, but still waiting on a human — the email click cannot override it.
    const after = await prisma.user.findFirst({ where: { email } });
    expect(after?.emailVerified).toBe(true);
    expect(after?.isActive).toBe(false);

    // The admin is told by mail, finds the person under their own tab, and
    // opening the account sends the mail the sign-in page promised.
    const mailed = (userId: string, eventKey: string) => prisma.notificationDelivery.count({ where: { userId, eventKey, channel: 'email' } });
    await seedUser(adminEmail, password, 'ADMIN', 'Olga Opens');
    await expect.poll(() => prisma.notificationDelivery.count({ where: { eventKey: 'signup.pendingApproval', channel: 'email', dedupeKey: { contains: after!.id } } })).toBeGreaterThan(0);
    expect(await mailed(after!.id, 'signup.approved')).toBe(0);
    await signInAsFreshUser(page, adminEmail, password, '/admin');
    await page.goto('/admin/users?view=WAITING');
    const row = page.getByText(email, { exact: true });
    await expect(row).toBeVisible();
    await page.goto(`/admin/users?view=WAITING&search=${encodeURIComponent(email)}`);
    await page.getByRole('button', { name: 'Activate', exact: true }).click();
    await expect(row).toHaveCount(0);
    expect((await prisma.user.findFirst({ where: { email } }))?.isActive).toBe(true);
    await expect.poll(() => mailed(after!.id, 'signup.approved')).toBe(1);
  } finally {
    await cleanupByEmail(email);
    await cleanupByEmail(adminEmail);
    // Leave the shared DB on the default, or every later test inherits 'manual'.
    await setDefaultOrgSetting('selfRegistration', 'auto');
  }
});

// #1095: the form must not read as "invitation required". The token field is
// folded away for a visitor arriving without one, and unfolded for a visitor
// who arrived through an invitation link.
test('the register form hides the invitation field unless you arrived with one', async ({ page }) => {
  await page.goto('/auth/register');
  await expect(page.locator('input[name="token"]')).toHaveCount(0);
  const toggle = page.getByTestId('have-invite-toggle');
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(page.locator('input[name="token"]')).toBeVisible();

  // A link whose token opens nothing says so, and leads to the form with the
  // field, so a code can still be typed in.
  // (A live invitation shows who invites instead: e2e/invited-first-day.spec.ts.)
  await page.goto('/auth/register?token=e2e-not-a-real-token');
  await expect(page.getByTestId('invitation-dead')).toBeVisible();
  await page.getByTestId('register-without-invitation').click();
  await page.waitForURL((u) => u.pathname === '/auth/register' && !u.search);
  await page.getByTestId('have-invite-toggle').click();
  await expect(page.locator('input[name="token"]')).toBeVisible();
});
