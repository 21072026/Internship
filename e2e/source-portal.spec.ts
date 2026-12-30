import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a source user can log in and submit mentees that show up for the admin', async ({ page }) => {
  const adminEmail = uniqueEmail('sp-admin');
  const sourceUserEmail = uniqueEmail('sp-source');
  await seedUser(adminEmail, 'AdminPass123', 'ADMIN', 'SP Admin');
  const sourceUser = await seedUser(sourceUserEmail, 'SourcePass123', 'SOURCE', 'Fair Rep');
  const source = await prisma.source.create({ data: { name: `Fair ${Date.now()}` } });
  await prisma.user.update({ where: { id: sourceUser.id }, data: { sourceId: source.id } });
  const menteeEmail = uniqueEmail('sp-mentee');

  try {
    // Source signs in and lands on the source portal.
    await signInAsFreshUser(page, sourceUserEmail, 'SourcePass123', '/source');

    // Submit a mentee.
    const res = await page.request.post('/api/source/mentees', {
      data: { fullName: 'Sourced Mentee', email: menteeEmail, university: 'TU', skills: 'React, SQL' },
    });
    expect(res.status()).toBe(201);

    // It appears in the source's own list (pending, unassigned).
    const list = await (await page.request.get('/api/source/mentees')).json();
    const mine = list.mentees.find((m: { email: string }) => m.email === menteeEmail.toLowerCase());
    expect(mine).toBeTruthy();
    expect(mine.assigned).toBe(false);

    // The mentee exists as a MENTEE tagged with this source (visible to admin filters).
    const mentee = await prisma.user.findFirst({ where: { email: menteeEmail.toLowerCase() } });
    expect(mentee?.role).toBe('MENTEE');
    expect(mentee?.sourceId).toBe(source.id);

    // The org's admins hear about it, with the way to the record; no e-mail.
    const bell = await prisma.notification.findFirst({ where: { type: 'source.menteeSubmitted', link: `/admin/candidates/${mentee!.id}` } });
    expect(bell?.params).toEqual({ name: 'Sourced Mentee', source: source.name });

    // Once a mentorship is over it says so: the partner's graduate is not waiting for a mentor.
    const mentorship = await prisma.mentorshipRelation.create({ data: { mentorId: sourceUser.id, menteeId: mentee!.id, status: 'COMPLETED', completedAt: new Date(), startDate: new Date() } });
    try {
      await page.goto('/source');
      const row = page.getByTestId(`src-mentee-${mentee!.id}`);
      await expect(row).toContainText('Mentorship ended');
      await expect(row).not.toContainText('Awaiting a mentor');
      await prisma.mentorshipRelation.update({ where: { id: mentorship.id }, data: { status: 'ACTIVE' } });
      await page.reload();
      await expect(row).toContainText('Mentor: Fair Rep');
    } finally {
      await prisma.mentorshipRelation.delete({ where: { id: mentorship.id } });
    }

    // Admin can filter candidates by this source and find the mentee.
    await signInAsFreshUser(page, adminEmail, 'AdminPass123', '/admin');
    const cands = await (await page.request.get(`/api/candidates?source=${source.id}`)).json();
    expect(cands.candidates.some((c: { id: string }) => c.id === mentee!.id)).toBeTruthy();

    // The count on the source list opens exactly these candidates.
    await page.goto('/admin/sources');
    await page.getByTestId(`source-mentees-${source.id}`).click();
    await page.waitForURL(`**/admin/candidates?source=${source.id}`);
    await expect(page.getByTestId('candidates-desktop-list').getByTestId(`candidate-card-${mentee!.id}`)).toBeVisible();
  } finally {
    await prisma.notification.deleteMany({ where: { type: 'source.menteeSubmitted', params: { path: '$.source', equals: source.name } } });
    await cleanupByEmail(menteeEmail);
    await prisma.user.updateMany({ where: { id: sourceUser.id }, data: { sourceId: null } });
    await prisma.source.deleteMany({ where: { id: source.id } });
    await cleanupByEmail(sourceUserEmail);
    await cleanupByEmail(adminEmail);
  }
});
