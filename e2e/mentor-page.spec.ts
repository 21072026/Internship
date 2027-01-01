import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

// A mentor's own page (#4988): who waits, who came before, and the edit in place.

const PASSWORD = 'MentorPage123';
const DAY = 86_400_000;

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('the mentor page shows contact and follow-up per mentee, earlier mentees, and edits capacity', async ({ page }) => {
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const org = await prisma.organization.create({ data: { name: `Mentor Page ${stamp}`, slug: `mpage-${stamp}` } });
  const mails: string[] = [];
  const person = async (role: 'ADMIN' | 'MENTOR' | 'MENTEE', name: string) => {
    const mail = uniqueEmail('mpage');
    mails.push(mail);
    return seedUser(mail, PASSWORD, role, name, org.id);
  };
  try {
    await person('ADMIN', 'Page Admin');
    const mentor = await person('MENTOR', 'Page Mentor');
    const spoken = await person('MENTEE', 'Spoken Mentee');
    const silent = await person('MENTEE', 'Silent Mentee');
    const past = await person('MENTEE', 'Past Mentee');
    const startDate = new Date(Date.now() - 90 * DAY);
    const pair = await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: spoken.id, startDate } });
    await prisma.interactionLog.create({ data: { relationId: pair.id, type: 'Meeting', notes: 'Spoke', date: new Date(Date.now() - 2 * DAY) } });
    await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: silent.id, startDate, nextActionAt: new Date(Date.now() - 3 * DAY) } });
    await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: mentor.id, menteeId: past.id, startDate, status: 'COMPLETED', lifecycleState: 'COMPLETED', completedAt: new Date() } });

    await signInAndSettle(page, mails[0], PASSWORD, '/admin');
    await page.goto(`/admin/mentors/${mentor.id}`);
    await expect(page.getByTestId(`mentee-contact-${spoken.id}`).locator('time')).toBeVisible();
    await expect(page.getByTestId(`mentee-contact-${silent.id}`)).toContainText('Not yet');
    await expect(page.getByTestId(`mentee-contact-${silent.id}`).getByTestId('follow-up-status')).toBeVisible();

    const earlier = page.getByTestId('earlier-mentees');
    await expect(earlier).toContainText('Earlier mentees (1)');
    await expect(earlier.getByRole('link', { name: 'Past Mentee' })).toBeHidden();
    await earlier.locator('summary').click();
    await expect(earlier.getByRole('link', { name: 'Past Mentee' })).toBeVisible();

    await page.getByTestId('mentor-edit').click();
    await page.getByRole('dialog').getByRole('spinbutton').fill('2');
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('2/2 mentee')).toBeVisible();
  } finally {
    await prisma.interactionLog.deleteMany({ where: { relation: { orgId: org.id } } }).catch(() => {});
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    for (const mail of mails) await cleanupByEmail(mail);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});
