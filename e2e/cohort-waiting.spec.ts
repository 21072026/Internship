import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

// A cohort opens its people, and says how many of them wait (#4990).

const PASSWORD = 'CohortWait123';
const DAY = 86_400_000;

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a cohort row opens its people and counts the waiting ones as the list does', async ({ page }) => {
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const org = await prisma.organization.create({ data: { name: `Cohort Wait ${stamp}`, slug: `cwait-${stamp}` } });
  const mails: string[] = [];
  const person = async (role: 'ADMIN' | 'MENTOR' | 'MENTEE', name: string, isActive = true) => {
    const mail = uniqueEmail('cwait');
    mails.push(mail);
    const user = await seedUser(mail, PASSWORD, role, name, org.id);
    if (!isActive) await prisma.user.update({ where: { id: user.id }, data: { isActive } });
    return user;
  };
  try {
    await person('ADMIN', 'Cohort Admin');
    const mentor = await person('MENTOR', 'Cohort Mentor');
    const cohort = await prisma.cohort.create({ data: { orgId: org.id, name: 'Autumn group' } });
    const calm = await prisma.cohort.create({ data: { orgId: org.id, name: 'Calm group' } });
    const startDate = new Date(Date.now() - 90 * DAY);
    const join = async (name: string, more: { cohortId: string; nextActionAt?: Date }, isActive = true) => {
      const mentee = await person('MENTEE', name, isActive);
      return prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: mentee.id, startDate, ...more } });
    };
    const spoken = await join('Spoken Mentee', { cohortId: cohort.id, nextActionAt: new Date(Date.now() + 5 * DAY) });
    await prisma.interactionLog.create({ data: { relationId: spoken.id, type: 'Meeting', notes: 'Spoke', date: new Date(Date.now() - DAY) } });
    await join('Silent Mentee', { cohortId: cohort.id, nextActionAt: new Date(Date.now() - 3 * DAY) });
    await join('Unplanned Mentee', { cohortId: cohort.id });
    await join('Closed Account', { cohortId: cohort.id, nextActionAt: new Date(Date.now() - 3 * DAY) }, false);
    const other = await join('Other Mentee', { cohortId: calm.id, nextActionAt: new Date(Date.now() + 5 * DAY) });
    await prisma.interactionLog.create({ data: { relationId: other.id, type: 'Meeting', notes: 'Spoke', date: new Date(Date.now() - DAY) } });

    await signInAndSettle(page, mails[0], PASSWORD, '/admin');
    await page.goto('/admin/cohorts');
    await expect(page.getByTestId(`quiet-${cohort.id}`)).toHaveText('No recent contact: 2');
    await expect(page.getByTestId(`follow-up-late-${cohort.id}`)).toHaveText('Follow-up overdue: 1');
    await expect(page.getByTestId(`cohort-people-${calm.id}`)).toBeVisible();
    await expect(page.getByTestId(`quiet-${calm.id}`)).toHaveCount(0);

    // The number and the list it opens are the same people.
    await page.getByTestId(`quiet-${cohort.id}`).click();
    const list = page.getByTestId('candidates-desktop-list');
    await expect(list.getByText('Silent Mentee')).toBeVisible();
    await expect(list.getByText('Unplanned Mentee')).toBeVisible();
    await expect(list.getByText('Spoken Mentee')).toHaveCount(0);

    await page.goto('/admin/cohorts');
    await page.getByTestId(`cohort-people-${cohort.id}`).click();
    await expect(list.getByText('Spoken Mentee')).toBeVisible();
    await expect(list.getByText('Other Mentee')).toHaveCount(0);

    // The list names the cohort, and lets go of it.
    await expect(page.getByTestId('candidates-cohort-filter')).toHaveValue(cohort.id);
    await page.getByTestId('candidates-cohort-filter').selectOption('');
    await expect(list.getByText('Other Mentee')).toBeVisible();
  } finally {
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } });
    await prisma.cohort.deleteMany({ where: { orgId: org.id } });
    for (const mail of mails) await cleanupByEmail(mail);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});
