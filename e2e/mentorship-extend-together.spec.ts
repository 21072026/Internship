import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { acceptConfirmDialog } from './helpers/confirm';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

// A programme runs longer: the pairs about to end are ticked and extended together.

const PASSWORD = 'ExtendAll123';
const DAY = 86_400_000;
const utcDay = (days: number) => new Date(`${new Date(Date.now() + days * DAY).toISOString().slice(0, 10)}T00:00:00Z`);

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('pairs about to end are extended or completed in one step, those ending later are left alone', async ({ page }) => {
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const [org, other] = await Promise.all(['a', 'b'].map((k) => prisma.organization.create({ data: { name: `Extend ${k} ${stamp}`, slug: `ext-${k}-${stamp}` } })));
  const orgIds = [org.id, other.id];
  const emails = ['admin', 'mentor', 'm1', 'm2', 'm3', 'm4'].map((n) => uniqueEmail(`ext-${n}`));
  try {
    await seedUser(emails[0], PASSWORD, 'ADMIN', 'Extend Admin', org.id);
    const mentor = await seedUser(emails[1], PASSWORD, 'MENTOR', 'Extend Mentor', org.id);
    const pair = async (email: string, name: string, orgId: string, end: Date) => {
      const mentee = await seedUser(email, PASSWORD, 'MENTEE', name, orgId);
      return prisma.mentorshipRelation.create({ data: { orgId, mentorId: mentor.id, menteeId: mentee.id, startDate: utcDay(-90), expectedEndDate: end } });
    };
    const soon = await pair(emails[2], 'Soon One', org.id, utcDay(5));
    const past = await pair(emails[3], 'Past Two', org.id, utcDay(-3));
    const far = await pair(emails[4], 'Far Three', org.id, utcDay(200));
    const foreign = await pair(emails[5], 'Foreign Four', other.id, utcDay(5));
    const end = async (id: string) => (await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id } })).expectedEndDate!.toISOString().slice(0, 10);

    await signInAndSettle(page, emails[0], PASSWORD, '/admin');
    await page.goto('/admin/mentorship');
    await expect(page.locator('[data-testid^="mentorship-row-"]')).toHaveCount(3);
    await expect(page.getByTestId('extend-bar')).toHaveCount(0);

    await page.goto('/admin/mentorship?attention=ending');
    await expect(page.locator('[data-testid^="mentorship-row-"]')).toHaveCount(2);
    await page.getByTestId('extend-select-all').check();
    await expect(page.getByTestId(`extend-pick-${past.id}`)).toBeChecked();
    const until = utcDay(120).toISOString().slice(0, 10);
    await page.getByTestId('extend-by').selectOption('day');
    await expect(page.getByTestId('extend-apply')).toBeDisabled();
    await page.getByTestId('extend-until').fill(until);
    await page.getByTestId('extend-apply').click();
    await expect(page.getByText('Extended: 2')).toBeVisible();
    await expect(page.locator('[data-testid^="mentorship-row-"]')).toHaveCount(0);
    expect(await end(soon.id)).toBe(until);
    expect(await end(past.id)).toBe(until);

    // The pairs of one cohort are ticked the same way, whenever they end.
    const cohort = await prisma.cohort.create({ data: { orgId: org.id, name: 'Winter Intake' } });
    await prisma.mentorshipRelation.update({ where: { id: far.id }, data: { cohortId: cohort.id } });
    await page.goto('/admin/cohorts');
    await page.getByTestId(`cohort-actions-${cohort.id}`).click();
    await page.getByTestId(`cohort-pairs-${cohort.id}`).click();
    await page.waitForURL(/program=/);
    await expect(page.getByTestId(`extend-pick-${far.id}`)).toBeVisible();
    await expect(page.getByTestId(`extend-pick-${soon.id}`)).toHaveCount(0);

    // Or they are written to: the form opens with the ticked pairs as recipients.
    await page.getByTestId(`extend-pick-${far.id}`).check();
    await page.getByTestId('extend-email').click();
    await page.waitForURL((u) => u.pathname === '/admin/email');
    await expect(page.getByText('Recipients (1/3)')).toBeVisible();
    await expect(page.getByLabel('Far Three').first()).toBeChecked();

    // A pair that ends later stays, another organization's is not found; both are counted.
    const farEnd = await end(far.id);
    const res = await page.request.post('/api/admin/mentorship/extend', { data: { ids: [soon.id, far.id, foreign.id], until: utcDay(150).toISOString().slice(0, 10) } });
    expect(await res.json()).toEqual({ extended: 1, skipped: 2 });
    expect(await end(far.id)).toBe(farEnd);
    expect(await end(foreign.id)).toBe(utcDay(5).toISOString().slice(0, 10));
    expect((await page.request.post('/api/admin/mentorship/extend', { data: { ids: [soon.id], until: 'soon' } })).status()).toBe(400);

    // The programme is over instead: both are completed in one step.
    await prisma.mentorshipRelation.updateMany({ where: { id: { in: [soon.id, past.id] } }, data: { expectedEndDate: utcDay(2) } });
    await page.goto('/admin/mentorship?attention=ending');
    await page.getByTestId('extend-select-all').check();
    await page.getByTestId('extend-complete').click();
    await acceptConfirmDialog(page);
    await expect(page.getByText('Completed: 2')).toBeVisible();
    const ended = await prisma.mentorshipRelation.findMany({ where: { orgId: org.id, status: 'COMPLETED' }, select: { id: true, lifecycleState: true, endReasonCode: true } });
    expect(ended.map((r) => r.id).sort()).toEqual([soon.id, past.id].sort());
    expect(ended[0]).toMatchObject({ lifecycleState: 'COMPLETED', endReasonCode: 'programme_ended' });
  } finally {
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: { in: orgIds } } }).catch(() => {});
    await prisma.cohort.deleteMany({ where: { orgId: { in: orgIds } } }).catch(() => {});
    for (const email of emails) await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: { in: orgIds } } }).catch(() => {});
  }
});
