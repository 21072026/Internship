import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';

const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@example.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'ChangeMe123!';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('admin can open a mentee detail page with profile + mentorship', async ({ page }) => {
  const mentorEmail = uniqueEmail('mentor');
  const menteeEmail = uniqueEmail('mentee');
  const mentor = await seedUser(mentorEmail, 'Pass1234!', 'MENTOR', 'Detail Mentor');
  const mentee = await seedUser(menteeEmail, 'Pass1234!', 'MENTEE', 'Detail Mentee');
  await prisma.user.update({ where: { id: mentee.id }, data: { city: 'Köln', university: 'TU', phone: '+49 30 1234567' } });
  await prisma.mentorshipRelation.create({
    data: { mentorId: mentor.id, menteeId: mentee.id, pipelineStatus: 'INTERNSHIP_IN_PROGRESS_450' },
  });

  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', ADMIN_EMAIL);
    await page.fill('input[type="password"]', ADMIN_PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => !u.pathname.includes('/auth/signin'), { timeout: 20_000 });

    await page.goto(`/admin/candidates/${mentee.id}`);
    await expect(page.getByRole('heading', { name: 'Detail Mentee' })).toBeVisible();
    await expect(page.getByText('Köln')).toBeVisible();
    // The address and the number are used where they stand.
    await expect(page.getByRole('link', { name: menteeEmail })).toHaveAttribute('href', `mailto:${menteeEmail}`);
    await expect(page.getByRole('link', { name: '+49 30 1234567' })).toHaveAttribute('href', 'tel:+49301234567');
    await page.getByRole('button', { name: `Copy: ${menteeEmail}` }).click();
    await expect(page.getByTestId('toast-stack')).toContainText('Copied');
    // Scoped to the mentorship card: the page also carries a "who referred them"
    // picker whose <option> list contains every mentor's name (#51).
    await expect(page.getByTestId('mentorship-mentor')).toHaveText('Detail Mentor');
    await expect(page.getByText('450 · Internship in progress').first()).toBeVisible();
  } finally {
    await cleanupByEmail(mentorEmail);
    await cleanupByEmail(menteeEmail);
  }
});
