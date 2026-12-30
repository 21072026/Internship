import { test, type Page } from '@playwright/test';
import { generateLoginLinkToken, hashLoginLinkToken } from '../src/lib/magicLinkToken';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';

// A link from a mail, opened signed out: signing in ends on that page, not on
// the dashboard, and a page of another role still ends at the person's own home.

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('signing in ends on the page the link pointed at', async ({ page, browser }) => {
  const mentorEmail = uniqueEmail('way-back-mentor');
  const menteeEmail = uniqueEmail('way-back-mentee');
  const mentor = await seedUser(mentorEmail, 'MentorPass123', 'MENTOR', 'Way Back Mentor');
  const mentee = await seedUser(menteeEmail, 'MenteePass123', 'MENTEE', 'Way Back Mentee');
  const rel = await prisma.mentorshipRelation.create({ data: { mentorId: mentor.id, menteeId: mentee.id, status: 'ACTIVE' } });
  const signIn = async (page: Page, email: string, password: string) => {
    await page.waitForURL((u) => u.pathname === '/auth/signin', { timeout: 20_000 });
    await page.fill('input[type="email"]', email);
    await page.fill('input[type="password"]', password);
    await page.click('button[type="submit"]');
  };

  try {
    await page.goto(`/mentor/mentees/${rel.id}?from=mail`);
    await signIn(page, mentorEmail, 'MentorPass123');
    await page.waitForURL((u) => u.pathname === `/mentor/mentees/${rel.id}` && u.search === '?from=mail', { timeout: 20_000 });

    // Somebody whose account may not open the page: their own home, no loop.
    const other = await (await browser.newContext()).newPage();
    await other.goto('/admin/candidates');
    await signIn(other, menteeEmail, 'MenteePass123');
    await other.waitForURL((u) => u.pathname === '/portal', { timeout: 20_000 });
  } finally {
    await cleanupByEmail(mentorEmail);
    await cleanupByEmail(menteeEmail);
  }
});

test('a mailed link and SSO end on the page that was asked for, and only once', async ({ browser }) => {
  const email = uniqueEmail('way-back-link');
  const user = await seedUser(email, 'MenteePass123', 'MENTEE', 'Way Back Link');
  const complete = {
    magic: async () => {
      const raw = generateLoginLinkToken();
      await prisma.loginLinkToken.create({ data: { tokenHash: hashLoginLinkToken(raw), userId: user.id, expiresAt: new Date(Date.now() + 600_000) } });
      return `/auth/magic/complete?token=${raw}`;
    },
    sso: async () => {
      const token = generateLoginLinkToken();
      await prisma.ssoLoginGrant.create({ data: { token, userId: user.id, expiresAt: new Date(Date.now() + 60_000) } });
      return `/auth/sso/complete?token=${token}`;
    },
  };

  try {
    for (const way of ['magic', 'sso'] as const) {
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto('/portal/jobs?from=mail');
      await page.waitForURL((u) => u.pathname === '/auth/signin', { timeout: 20_000 });
      // A refused attempt in between does not lose the target.
      await page.goto('/auth/signin?error=sso_failed');
      // The link in the mail opens in a tab of its own.
      const tab = await context.newPage();
      await tab.goto(await complete[way]());
      await tab.waitForURL((u) => u.pathname === '/portal/jobs' && u.search === '?from=mail', { timeout: 30_000 });

      // Signing in again without a target ends at home.
      await context.clearCookies();
      await tab.goto(await complete[way]());
      await tab.waitForURL((u) => u.pathname === '/portal', { timeout: 30_000 });
      await context.close();
    }
  } finally {
    await cleanupByEmail(email);
  }
});
