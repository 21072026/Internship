import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('admin can rename and delete a cohort', async ({ page }) => {
  const adminEmail = uniqueEmail('ce-admin');
  await seedUser(adminEmail, 'AdminPass123', 'ADMIN', 'CE Admin');
  const cohort = await prisma.cohort.create({ data: { name: `Cohort ${Date.now()}`, term: '2026' } });

  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', adminEmail);
    await page.fill('input[type="password"]', 'AdminPass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });

    // Rename via API (the UI uses a prompt()).
    const renamed = await page.request.patch(`/api/cohorts/${cohort.id}`, { data: { name: 'Renamed Cohort' } });
    expect(renamed.ok()).toBeTruthy();
    expect((await renamed.json()).cohort.name).toBe('Renamed Cohort');

    // Delete.
    const del = await page.request.delete(`/api/cohorts/${cohort.id}`);
    expect(del.ok()).toBeTruthy();
    const gone = await prisma.cohort.findUnique({ where: { id: cohort.id } });
    expect(gone).toBeNull();
  } finally {
    await prisma.cohort.deleteMany({ where: { id: cohort.id } });
    await cleanupByEmail(adminEmail);
  }
});

test('a finished cohort is archived: off the list and the pickers, still in the filters and on its people', async ({ page }) => {
  const stamp = `${Date.now()}`;
  const org = await prisma.organization.create({ data: { name: `Archive ${stamp}`, slug: `archive-${stamp}`, vertical: 'INTERNSHIP' } });
  const email = uniqueEmail('ca-admin');
  const admin = await seedUser(email, 'AdminPass123', 'ADMIN', 'CA Admin', org.id);
  const mentor = await seedUser(uniqueEmail('ca-mentor'), 'AdminPass123', 'MENTOR', 'CA Mentor', org.id);
  const mentee = await seedUser(uniqueEmail('ca-mentee'), 'AdminPass123', 'MENTEE', 'CA Mentee', org.id);
  const [old, next] = await Promise.all(['Spring intake', 'Autumn intake'].map((name) => prisma.cohort.create({ data: { orgId: org.id, name } })));
  const relation = await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: mentee.id, cohortId: old.id } });
  try {
    await signInAsFreshUser(page, email, 'AdminPass123', '/admin');
    await page.goto('/admin/cohorts');
    await page.getByTestId(`cohort-actions-${old.id}`).click();
    await page.getByTestId(`cohort-archive-${old.id}`).click();
    // One pair still runs in it: said first, with its list.
    await expect(page.getByTestId('cohort-open-running')).toHaveAttribute('href', `/admin/mentorship?program=${old.id}&status=ACTIVE`);
    await expect(page.getByTestId('cohort-open-running')).toContainText('1');
    await expect(page.getByTestId('cohort-open-certificates')).toHaveCount(0);
    await page.getByRole('button', { name: 'Archive anyway' }).click();
    await expect(page.getByTestId(`cohort-row-${old.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`cohort-row-${next.id}`)).toBeVisible();

    // The list of pairs can still be narrowed to it.
    await page.goto('/admin/mentorship');
    const filter = page.getByTestId('program-filter');
    await expect(filter.locator('option', { hasText: 'Spring intake' })).toHaveCount(1);
    // Its own person keeps it on the record.
    await page.goto(`/admin/candidates/${mentee.id}`);
    await expect(page.locator('select').filter({ has: page.locator('option', { hasText: 'Spring intake' }) })).toHaveValue(old.id);
    expect((await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: relation.id } })).cohortId).toBe(old.id);
    // A matching round is run for a running one only.
    await page.goto('/admin/matching/rounds');
    await expect(page.getByTestId('round-cohort').locator('option', { hasText: 'Autumn intake' })).toHaveCount(1);
    await expect(page.getByTestId('round-cohort').locator('option', { hasText: 'Spring intake' })).toHaveCount(0);

    await page.goto('/admin/cohorts');
    await page.getByTestId('cohort-show-archived').click();
    await page.getByTestId(`cohort-actions-${old.id}`).click();
    await page.getByTestId(`cohort-archive-${old.id}`).click();
    await page.getByTestId('cohort-show-all').click();
    await expect(page.getByTestId(`cohort-row-${old.id}`)).toBeVisible();
    await expect(page.getByTestId('cohort-show-archived')).toHaveCount(0);
  } finally {
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } });
    await prisma.cohort.deleteMany({ where: { orgId: org.id } });
    await prisma.user.deleteMany({ where: { id: { in: [admin.id, mentor.id, mentee.id] } } });
    await prisma.organization.delete({ where: { id: org.id } });
  }
});
