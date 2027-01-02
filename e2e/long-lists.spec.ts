import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';

// An organization with hundreds of people: the screens that hold every row draw
// the first ones, say how many there are, and still search all of them.

const PW = 'LongLists123!';

test.afterAll(async () => { await prisma.$disconnect(); });

test('long admin lists are drawn in parts and searched whole', async ({ page }) => {
  const stamp = `${Date.now()}-${Math.round(performance.now())}`;
  const org = await prisma.organization.create({ data: { name: `Long ${stamp}`, slug: `long-${stamp}` } });
  const emails = [uniqueEmail('long-admin'), uniqueEmail('long-mentor')];
  try {
    await seedUser(emails[0], PW, 'ADMIN', 'Long Admin', org.id);
    const mentor = await seedUser(emails[1], PW, 'MENTOR', 'Long Mentor', org.id);
    const no = (i: number) => String(i).padStart(3, '0');
    await prisma.user.createMany({ data: Array.from({ length: 130 }, (_, i) => ({ orgId: org.id, email: `long${i}-${stamp}@acme.example`, fullName: `Person ${no(i)}`, password: 'x', role: 'MENTEE' as const })) });
    const people = await prisma.user.findMany({ where: { orgId: org.id, role: 'MENTEE' }, orderBy: { fullName: 'asc' } });
    await prisma.mentorshipRelation.createMany({
      data: people.map((p, i) => ({ orgId: org.id, mentorId: mentor.id, menteeId: p.id, startDate: new Date(Date.UTC(2026, 0, 1) - i * 86_400_000) })),
    });
    await signInAndSettle(page, emails[0], PW, '/admin');

    await page.goto('/admin/meetings');
    await expect(page.getByLabel('Person 000')).toBeVisible();
    await expect(page.getByLabel('Person 120')).toHaveCount(0);
    // One ticked through the search stays in the list; "all" still means everybody.
    await page.getByTestId('meetings-invitee-search').fill('person 120');
    await page.getByLabel('Person 120').check();
    await page.getByTestId('meetings-invitee-search').fill('');
    await expect(page.getByLabel('Person 120')).toBeChecked();
    await expect(page.getByTestId('meetings-invitees-more')).toHaveText('Show more (101 of 130)');
    await page.getByLabel('Select all').check();
    await expect(page.getByText('Schedule a meeting (130)')).toBeVisible();

    await page.goto('/admin/agreements');
    const pairs = page.getByTestId('agreement-report').locator('tbody tr');
    await expect(pairs).toHaveCount(100);
    await page.getByTestId('agreement-more').click();
    await expect(pairs).toHaveCount(130);
    await expect(page.getByTestId('agreement-more')).toHaveCount(0);

    await page.goto('/admin/mentee-activity');
    const cards = page.getByTestId('activity-card');
    await expect(cards).toHaveCount(50);
    // So many people are compared in a table, which sorts the whole list.
    await page.getByTestId('activity-table').getByTestId('sort-name').click();
    await expect(page.getByRole('columnheader', { name: 'Person' })).toHaveAttribute('aria-sort', 'ascending');
    await page.getByTestId('activity-search').fill('person 129');
    await expect(cards).toHaveCount(1);
    await page.getByTestId('activity-search').fill('');
    // Paper gets every row.
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await expect(cards).toHaveCount(130);
  } finally {
    await prisma.mentorshipRelation.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    for (const email of emails) await cleanupByEmail(email);
    await prisma.user.deleteMany({ where: { orgId: org.id } }).catch(() => {});
    await prisma.organization.deleteMany({ where: { id: org.id } }).catch(() => {});
  }
});
