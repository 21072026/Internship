import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('public application form creates a mentee linked to the mentor', async ({ page }) => {
  const mentorEmail = uniqueEmail('applymentor');
  const applicantEmail = uniqueEmail('applicant');
  const mentor = await seedUser(mentorEmail, 'MentorPass123!', 'MENTOR', 'Apply Mentor');

  try {
    // No auth — this is a public page.
    await page.goto(`/apply/${mentor.id}`);
    await expect(page.getByRole('heading', { name: 'Apply for mentorship' })).toBeVisible({ timeout: 10_000 });

    await page.getByLabel('Full name').fill('Walk In Applicant');
    await page.getByLabel(/^Email/).fill(applicantEmail);
    const submitted = page.waitForResponse(
      (r) => r.url().endsWith('/api/apply') && r.request().method() === 'POST'
    );
    await page.getByRole('button', { name: 'Submit application' }).click();
    await submitted;
    await expect(page.getByText('Application received')).toBeVisible({ timeout: 10_000 });

    // A mentee account was created and a PENDING application awaits the
    // mentor's accept/decline (#1188) — no instant relation any more.
    const mentee = await prisma.user.findFirst({ where: { email: applicantEmail } });
    expect(mentee?.role).toBe('MENTEE');
    const request = await prisma.mentorshipRequest.findFirst({
      where: { preferredMentorId: mentor.id, menteeId: mentee!.id },
    });
    expect(request?.status).toBe('PENDING');
    const rel = await prisma.mentorshipRelation.findFirst({
      where: { mentorId: mentor.id, menteeId: mentee!.id },
    });
    expect(rel).toBeNull();
  } finally {
    await cleanupByEmail(applicantEmail);
    await cleanupByEmail(mentorEmail);
  }
});

test('the application links the privacy notice, and a wrong link leads home', async ({ page }) => {
  const mentorEmail = uniqueEmail('applyprivacy');
  const mentor = await seedUser(mentorEmail, 'MentorPass123!', 'MENTOR', 'Privacy Mentor');
  try {
    await page.goto(`/apply/${mentor.id}`);
    await expect(page.getByTestId('apply-privacy')).toHaveAttribute('href', '/privacy');

    await page.goto('/apply/not-a-mentor');
    await expect(page.getByText('This application link is invalid.')).toBeVisible();
    await page.getByTestId('apply-home').click();
    await page.waitForURL((u) => u.pathname === '/');
  } finally {
    await cleanupByEmail(mentorEmail);
  }
});
