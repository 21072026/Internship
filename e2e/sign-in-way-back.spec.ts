import { test, type Page } from '@playwright/test';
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
