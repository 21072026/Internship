import { test, expect } from '@playwright/test';
import { decode, encode } from 'next-auth/jwt';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { acceptConfirmDialog } from './helpers/confirm';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('impersonating a company user loads that company\'s candidates', async ({ page }) => {
  const adminEmail = uniqueEmail('impco-admin');
  const companyEmail = uniqueEmail('impco-company');
  const mentorEmail = uniqueEmail('impco-mentor');
  const menteeEmail = uniqueEmail('impco-mentee');
  const admin = await seedUser(adminEmail, 'AdminPass123!', 'ADMIN', 'ImpCo Admin');
  const companyUser = await seedUser(companyEmail, 'x', 'COMPANY', 'ImpCo Login');
  const mentor = await seedUser(mentorEmail, 'x', 'MENTOR', 'ImpCo Mentor');
  const mentee = await seedUser(menteeEmail, 'x', 'MENTEE', 'Zoltan Candidate');
  // COMPANY reads of /api/mentorship fail closed without a tenant (#1227), so
  // the impersonated company user and the relation must share an org.
  const org = await prisma.organization.create({
    data: { name: `ImpCo Org ${Date.now()}`, slug: `impco-${Date.now()}` },
  });
  const company = await prisma.company.create({ data: { name: 'ImpCo GmbH', orgId: org.id } });
  await prisma.user.update({ where: { id: companyUser.id }, data: { companyId: company.id, orgId: org.id } });
  // /admin/users lists only the caller's tenant (#2542), so the admin doing the
  // impersonating has to live in the company user's org too.
  await prisma.user.update({ where: { id: admin.id }, data: { orgId: org.id } });
  const rel = await prisma.mentorshipRelation.create({
    data: { mentorId: mentor.id, menteeId: mentee.id, companyId: company.id, orgId: org.id },
  });

  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', adminEmail);
    await page.fill('input[type="password"]', 'AdminPass123!');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });

    await page.goto('/admin/users');
    const row = page.getByTestId(`user-row-${companyUser.id}`);
    await expect(row).toBeVisible({ timeout: 10_000 });
    await row.getByRole('button', { name: 'Login as' }).click();
    await acceptConfirmDialog(page);
    await page.waitForURL((u) => u.pathname.startsWith('/company'), { timeout: 20_000 });

    // The impersonated company session must carry companyId → candidates load.
    await expect(page.getByText('Zoltan Candidate')).toBeVisible({ timeout: 10_000 });
  } finally {
    await prisma.auditLog.deleteMany({ where: { targetId: companyUser.id } });
    await prisma.mentorshipRelation.deleteMany({ where: { id: rel.id } });
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(mentorEmail);
    await cleanupByEmail(companyEmail);
    await cleanupByEmail(adminEmail);
    await prisma.company.deleteMany({ where: { id: company.id } });
    await prisma.organization.deleteMany({ where: { id: org.id } });
  }
});

test('admin can impersonate a user and return to their own account', async ({ page }) => {
  const adminEmail = uniqueEmail('impadmin');
  const menteeEmail = uniqueEmail('impmentee');
  await seedUser(adminEmail, 'AdminPass123!', 'ADMIN', 'Imp Admin');
  const mentee = await seedUser(menteeEmail, 'MenteePass123!', 'MENTEE', 'Imp Mentee');

  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', adminEmail);
    await page.fill('input[type="password"]', 'AdminPass123!');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });

    // Start impersonating the mentee → lands on the mentee portal.
    await page.goto('/admin/users');
    const row = page.getByTestId(`user-row-${mentee.id}`);
    await expect(row).toBeVisible({ timeout: 10_000 });
    await row.getByRole('button', { name: 'Login as' }).click();
    await acceptConfirmDialog(page);
    await page.waitForURL((u) => u.pathname.startsWith('/portal'), { timeout: 20_000 });

    // The "viewing as" banner is shown, and the action was audited.
    await expect(page.getByText(/viewing the app as/i)).toBeVisible({ timeout: 10_000 });
    const started = await prisma.auditLog.findFirst({
      where: { action: 'IMPERSONATE_START', targetId: mentee.id },
    });
    expect(started).not.toBeNull();

    // …and on the screens that render their own chrome instead of the app shell:
    // Messages used to drop the banner entirely, stranding the admin in the
    // impersonated session with no visible way back.
    await page.goto('/messages');
    await expect(page.getByTestId('impersonation-banner')).toBeVisible({ timeout: 10_000 });
    await page.goto('/account');
    await expect(page.getByTestId('impersonation-banner')).toBeVisible({ timeout: 10_000 });

    // The person's own data file holds what they wrote for nobody else, so it is
    // neither offered nor served to the admin behind their session (#4547).
    await expect(page.locator('a[href="/api/account/export"]')).toHaveCount(0);
    const exported = await page.request.get('/api/account/export');
    expect(exported.status()).toBe(403);
    expect(await exported.json()).toMatchObject({ code: 'impersonating' });

    // Return to the admin account — from a shell-less screen, which is the point.
    await page.getByRole('button', { name: /Return to your account/ }).click();
    await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });
    await expect(page.getByText(/viewing the app as/i)).toHaveCount(0);
  } finally {
    await prisma.auditLog.deleteMany({ where: { targetId: mentee.id } });
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(adminEmail);
  }
});

test('the account page hides credential + delete cards while impersonating', async ({ page }) => {
  const adminEmail = uniqueEmail('impacct-admin');
  const menteeEmail = uniqueEmail('impacct-mentee');
  await seedUser(adminEmail, 'AdminPass123!', 'ADMIN', 'ImpAcct Admin');
  const mentee = await seedUser(menteeEmail, 'MenteePass123!', 'MENTEE', 'ImpAcct Mentee');

  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', adminEmail);
    await page.fill('input[type="password"]', 'AdminPass123!');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });

    // Sanity check: on the admin's OWN account page the danger zone is there.
    await page.goto('/account');
    await expect(page.getByTestId('delete-account-card')).toBeVisible({ timeout: 10_000 });

    await page.goto('/admin/users');
    const row = page.getByTestId(`user-row-${mentee.id}`);
    await expect(row).toBeVisible({ timeout: 10_000 });
    await row.getByRole('button', { name: 'Login as' }).click();
    await acceptConfirmDialog(page);
    await page.waitForURL((u) => u.pathname.startsWith('/portal'), { timeout: 20_000 });

    // Impersonated: /api/account rejects credential changes and deletion, so the
    // cards must not be offered — they used to ask for a password the admin
    // cannot know, and would have 400'd even with the right one.
    await page.goto('/account');
    await expect(page.getByTestId('impersonation-account-notice')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('delete-account-card')).toHaveCount(0);
    await expect(page.locator('#email-current-password')).toHaveCount(0);
    await expect(page.locator('#delete-current-password')).toHaveCount(0);
  } finally {
    await prisma.auditLog.deleteMany({ where: { targetId: mentee.id } });
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(adminEmail);
  }
});

// #1039 — an impersonating admin must not be able to touch the account holder's
// second factor (enrolling an authenticator only the admin holds, or stripping
// the one that protects the owner) or revoke every device they are signed in on.
test('impersonation cannot change 2FA or sign out the user\'s devices', async ({ page }) => {
  const adminEmail = uniqueEmail('imp2fa-admin');
  const menteeEmail = uniqueEmail('imp2fa-mentee');
  await seedUser(adminEmail, 'AdminPass123!', 'ADMIN', 'Imp2fa Admin');
  const mentee = await seedUser(menteeEmail, 'MenteePass123!', 'MENTEE', 'Imp2fa Mentee');

  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', adminEmail);
    await page.fill('input[type="password"]', 'AdminPass123!');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });

    // Sanity check: on the admin's OWN account page both cards are offered.
    await page.goto('/account');
    await expect(page.getByTestId('two-factor-card')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('sessions-card')).toBeVisible();

    await page.goto('/admin/users');
    const row = page.getByTestId(`user-row-${mentee.id}`);
    await expect(row).toBeVisible({ timeout: 10_000 });
    await row.getByRole('button', { name: 'Login as' }).click();
    await acceptConfirmDialog(page);
    await page.waitForURL((u) => u.pathname.startsWith('/portal'), { timeout: 20_000 });

    await page.goto('/account');
    await expect(page.getByTestId('impersonation-account-notice')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('two-factor-card')).toHaveCount(0);
    await expect(page.getByTestId('sessions-card')).toHaveCount(0);

    // The endpoints refuse it too — hiding the cards is not the guard.
    for (const action of ['setup', 'enable', 'disable']) {
      const res = await page.request.post('/api/account/2fa', {
        data: { action, code: '123456' },
      });
      expect(res.status(), `2fa ${action} while impersonating`).toBe(400);
    }
    const signOut = await page.request.post('/api/account/sign-out-all');
    expect(signOut.status()).toBe(400);

    // Reading the status stays allowed, and nothing was written to the account:
    // no pending secret from the rejected `setup`, no session cutoff.
    expect((await page.request.get('/api/account/2fa')).status()).toBe(200);
    const after = await prisma.user.findUnique({
      where: { id: mentee.id },
      select: { twoFactorEnabled: true, twoFactorSecret: true, sessionsValidFrom: true },
    });
    expect(after?.twoFactorEnabled).toBeFalsy();
    expect(after?.twoFactorSecret).toBeNull();
    expect(after?.sessionsValidFrom).toBeNull();

    // The impersonation session survived — the admin can still get back out.
    await expect(page.getByTestId('impersonation-banner')).toBeVisible();
  } finally {
    await prisma.auditLog.deleteMany({ where: { targetId: mentee.id } });
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(adminEmail);
  }
});

// #3876: the banner is mounted once and outlives every navigation, so a second
// impersonation in the same tab found the return button still disabled; and the
// 30-minute cap reverted the session in silence, the bar simply gone.
async function signInAdmin(page: import('@playwright/test').Page, email: string, password: string) {
  await page.goto('/auth/signin');
  await page.fill('input[type="email"], input[name="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });
}

test('two impersonations in one tab: the way back works both times (#3876)', async ({ page }) => {
  test.slow();
  const adminEmail = uniqueEmail('imp2-admin');
  const menteeEmail = uniqueEmail('imp2-mentee');
  await seedUser(adminEmail, 'AdminPass123!', 'ADMIN', 'Imp2 Admin');
  const mentee = await seedUser(menteeEmail, 'MenteePass123!', 'MENTEE', 'Imp2 Mentee');
  try {
    await signInAdmin(page, adminEmail, 'AdminPass123!');
    await page.goto('/admin/users');
    for (let round = 1; round <= 2; round++) {
      // No page.goto between the rounds: the banner must survive as one instance, as in the app.
      const row = page.getByTestId(`user-row-${mentee.id}`);
      await expect(row).toBeVisible({ timeout: 20_000 });
      await row.getByRole('button', { name: 'Login as' }).click();
      await acceptConfirmDialog(page);
      await page.waitForURL((u) => u.pathname.startsWith('/portal'), { timeout: 20_000 });
      const back = page.getByTestId('impersonation-return');
      await expect(back, `round ${round}`).toBeEnabled({ timeout: 10_000 });
      await back.click();
      await page.waitForURL((u) => u.pathname.startsWith('/admin/users'), { timeout: 20_000 });
      await expect(page.getByTestId('impersonation-banner')).toHaveCount(0);
    }
    expect(await prisma.auditLog.count({ where: { action: 'IMPERSONATE_STOP', targetId: mentee.id } })).toBe(2);
  } finally {
    await prisma.auditLog.deleteMany({ where: { targetId: mentee.id } });
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(adminEmail);
  }
});

test('when the 30-minute cap reverts the session, the bar says so instead of vanishing (#3876)', async ({ page, context, baseURL }) => {
  test.slow();
  const secret = process.env.NEXTAUTH_SECRET;
  test.skip(!secret, 'needs NEXTAUTH_SECRET to age the session token');
  const adminEmail = uniqueEmail('impcap-admin');
  const menteeEmail = uniqueEmail('impcap-mentee');
  const admin = await seedUser(adminEmail, 'AdminPass123!', 'ADMIN', 'ImpCap Admin');
  const mentee = await seedUser(menteeEmail, 'MenteePass123!', 'MENTEE', 'ImpCap Mentee');
  try {
    await signInAdmin(page, adminEmail, 'AdminPass123!');
    await page.goto('/admin/users');
    await page.getByTestId(`user-row-${mentee.id}`).getByRole('button', { name: 'Login as' }).click();
    await acceptConfirmDialog(page);
    await page.waitForURL((u) => u.pathname.startsWith('/portal'), { timeout: 20_000 });
    await expect(page.getByTestId('impersonation-banner')).toBeVisible({ timeout: 10_000 });

    // Age the impersonated session past its cap — the same token, its deadline moved back.
    const cookie = (await context.cookies(baseURL)).find((c) => c.name.endsWith('next-auth.session-token'));
    expect(cookie, 'session cookie').toBeTruthy();
    const token = await decode({ token: cookie!.value, secret: secret! });
    expect(token?.impersonatorId).toBe(admin.id);
    const aged = await encode({ token: { ...token!, impersonationExpiresAt: Date.now() - 1000 }, secret: secret! });
    await context.addCookies([{ ...cookie!, value: aged }]);

    await page.goto('/account');
    await expect(page.getByTestId('impersonation-banner')).toHaveCount(0);
    const ended = page.getByTestId('impersonation-ended');
    await expect(ended).toContainText('ended after 30 minutes', { timeout: 10_000 });
    const session = await (await page.request.get('/api/auth/session')).json();
    expect(session?.user?.id).toBe(admin.id);
    expect(session?.user?.impersonatorId ?? null).toBeNull();

    // Closed once, it stays closed in this tab.
    await page.getByTestId('impersonation-ended-dismiss').click();
    await expect(ended).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('impersonation-ended')).toHaveCount(0);
  } finally {
    await prisma.auditLog.deleteMany({ where: { targetId: mentee.id } });
    await cleanupByEmail(menteeEmail);
    await cleanupByEmail(adminEmail);
  }
});
