import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';

// The candidates list says when somebody was last in contact, and its "no recent
// contact" filter keeps the open records nobody wrote to (#4964).

const DAY = 24 * 60 * 60 * 1000;

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('last contact is shown, and the quiet filter keeps only open records without one', async ({ page }) => {
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const org = await prisma.organization.create({ data: { name: `Quiet ${stamp}`, slug: `quiet-${stamp}` } });
  const names = ['Quiet', 'Spoken', 'Fresh', 'Hired', 'Pooled'] as const;
  const emails = Object.fromEntries(names.map((n) => [n, uniqueEmail(`lc-${n.toLowerCase()}`)]));
  const staff = [uniqueEmail('lc-admin'), uniqueEmail('lc-mentor')];
  await seedUser(staff[0], 'LastContact123', 'ADMIN', 'Contact Admin', org.id);
  const mentor = await seedUser(staff[1], 'LastContact123', 'MENTOR', 'Contact Mentor', org.id);
  const ids: Record<string, string> = {};
  const old = new Date(Date.now() - 60 * DAY);
  for (const n of names) {
    const person = await seedUser(emails[n], 'LastContact123', 'MENTEE', `${n} Person`, org.id);
    ids[n] = person.id;
    const relation = await prisma.mentorshipRelation.create({
      data: {
        orgId: org.id, mentorId: mentor.id, menteeId: person.id,
        nextActionAt: n === 'Spoken' ? new Date(Date.now() - 3 * DAY) : null,
        startDate: n === 'Fresh' ? new Date() : old,
        pipelineStatus: n === 'Hired' ? 'EMPLOYED_700' : 'INTERNSHIP_IN_PROGRESS_450',
      },
    });
    // Put aside until a day to come: not on the quiet list, so not in its number.
    if (n === 'Pooled') await prisma.user.update({ where: { id: person.id }, data: { reEngageAt: new Date(Date.now() + 60 * DAY) } });
    if (n === 'Spoken') {
      await prisma.interactionLog.create({ data: { relationId: relation.id, type: 'Meeting', notes: 'Spoke', date: new Date(Date.now() - 2 * DAY) } });
    }
  }

  try {
    await signInAndSettle(page, staff[0], 'LastContact123', '/admin');
    await page.goto('/admin/candidates');
    await expect(page.getByTestId(`candidate-last-contact-${ids.Quiet}`)).toBeVisible();
    await expect(page.getByTestId(`candidate-last-contact-${ids.Spoken}`).locator('time')).toBeVisible();
    await expect(page.getByTestId(`candidate-last-contact-${ids.Quiet}`).locator('time')).toHaveCount(0);

    await page.getByTestId('candidates-stage-filter').selectOption('quiet');
    await expect(page.getByTestId(`candidate-card-${ids.Spoken}`)).toHaveCount(0);
    await expect(page.getByTestId(`candidate-card-${ids.Quiet}`)).toBeVisible();
    await expect(page.getByTestId('candidates-status-filter-chip')).toContainText('No recent contact');
    const res = await (await page.request.get('/api/candidates?status=quiet')).json();
    expect(res.candidates.map((c: { id: string }) => c.id)).toEqual([ids.Quiet]);

    // The dashboard names the same number and opens this list.
    await page.goto('/admin');
    await expect(page.getByTestId('dashboard-quiet')).toHaveText('No recent contact1');
    await page.getByTestId('dashboard-quiet').click();
    await page.waitForURL(/status=quiet/);
    await expect(page.getByTestId(`candidate-card-${ids.Quiet}`)).toBeVisible();

    await page.goto('/admin');
    await expect(page.getByTestId('dashboard-follow-up-late')).toHaveText('Follow-up overdue1');
    await page.getByTestId('dashboard-follow-up-late').click();
    await page.waitForURL(/status=follow-up-late/);
    await expect(page.getByTestId(`candidate-card-${ids.Spoken}`)).toBeVisible();

    // So do the staff lists, per person.
    for (const list of ['/admin/mentors', '/admin/users?role=MENTOR']) {
      await page.goto(list);
      await expect(page.getByTestId(`quiet-${mentor.id}`)).toHaveText('No recent contact: 1');
      await expect(page.getByTestId(`follow-up-late-${mentor.id}`)).toHaveText('Follow-up overdue: 1');
    }
    await page.getByTestId(`quiet-${mentor.id}`).click();
    await page.waitForURL((u) => u.searchParams.get('status') === 'quiet' && u.searchParams.get('owner') === mentor.id);
    await expect(page.getByTestId(`candidate-card-${ids.Quiet}`)).toBeVisible();
    await expect(page.getByTestId(`candidate-card-${ids.Spoken}`)).toHaveCount(0);

    // The mentor's account goes off without the question: their people are still found.
    await prisma.user.update({ where: { id: mentor.id }, data: { isActive: false } });
    await page.goto('/admin');
    await page.getByTestId('dashboard-owner-off').click();
    await page.waitForURL(/status=owner-off/);
    await expect(page.getByTestId('candidates-status-filter-chip')).toContainText("Mentor's account is off");
    await expect(page.getByTestId('candidates-desktop-list').locator('[data-testid^="candidate-card-"]')).toHaveCount(names.length);
    await page.goto('/admin/mentorship?attention=owner-off');
    await expect(page.locator('[data-testid^="mentorship-row-"]')).toHaveCount(names.length);
  } finally {
    await prisma.interactionLog.deleteMany({ where: { relation: { orgId: org.id } } }).catch(() => {});
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    for (const e of [...Object.values(emails), ...staff]) await cleanupByEmail(e);
    await prisma.setting.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    await prisma.organization.deleteMany({ where: { id: org.id } }).catch(() => {});
  }
});
