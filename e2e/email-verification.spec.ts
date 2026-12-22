import { test, expect } from '@playwright/test';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
import { prisma, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('unverified user is read-only until they confirm their email', async ({ page }) => {
  const email = uniqueEmail('unverified');
  const password = 'Unverified123!';
  const hash = await bcrypt.hash(password, 10);
  // Created by hand rather than via seedUser(), because this spec needs
  // emailVerified: false. That means opting into seedUser's other concession
  // explicitly: without mentorOnboardingSeenAt, a MENTOR's first /mentor visit
  // is redirected to the first-run wizard at /onboarding (#911), so the
  // sign-in's wait for the /mentor landing page times out.
  const user = await prisma.user.create({
    data: {
      email,
      password: hash,
      role: 'MENTOR',
      fullName: 'Unverified Mentor',
      skills: [],
      emailVerified: false,
      mentorOnboardingSeenAt: new Date(),
    },
  });

  try {
    // Signed in but unverified → the read-only banner is shown.
    await signInAsFreshUser(page, email, password, '/mentor');
    await expect(page.getByText(/read-only until you confirm/i)).toBeVisible();

    // A write is rejected by middleware with 403.
    const blocked = await page.request.post('/api/mentor/mentees', {
      data: { fullName: 'Should Be Blocked' },
    });
    expect(blocked.status()).toBe(403);

    // Verify the email via the link.
    const token = randomBytes(16).toString('hex');
    await prisma.emailVerificationToken.create({
      data: { token, userId: user.id, expiresAt: new Date(Date.now() + 60 * 60 * 1000) },
    });
    await page.goto(`/auth/verify?token=${token}`);
    await expect(page.getByText(/Email verified/i)).toBeVisible({ timeout: 10_000 });
    const refreshed = await prisma.user.findUnique({ where: { id: user.id } });
    expect(refreshed!.emailVerified).toBe(true);

    // Re-sign-in to pick up the verified flag in the session, then a write works.
    // Same user, but the stale JWT still carries emailVerified: false — the sign-in
    // has to actually happen, so it needs the same session teardown as a user switch.
    await signInAsFreshUser(page, email, password, '/mentor');
    await expect(page.getByText(/read-only until you confirm/i)).toHaveCount(0);
    const allowed = await page.request.post('/api/mentor/mentees', {
      data: { fullName: `Now Allowed Mentee ${Date.now()}` },
    });
    expect(allowed.status()).toBe(201);
  } finally {
    await cleanupByEmail(email);
  }
});
