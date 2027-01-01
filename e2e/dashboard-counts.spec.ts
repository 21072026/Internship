import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle, gotoSettled } from './helpers/auth';

// A number on the dashboard and the list it opens are one set (#4734). The
// overdue number counted hired, dropped and archived people and people with an
// agreed later date, and led to a report without a list; the people cards
// counted the archive the lists hide.

const PW = 'DashCounts123!';
const DAY = 86_400_000;

test.afterAll(async () => prisma.$disconnect());

test('the overdue number and the people cards count exactly what they open', async ({ page, baseURL }) => {
  const s = `${Date.now()}-${randomBytes(3).toString('hex')}`;
  const org = await prisma.organization.create({ data: { name: `Counts ${s}`, slug: `counts-${s}` } });
  const names = ['admin', 'mentor', 'gone-mentor', 'late', 'hired', 'pooled', 'archived', 'ontime'] as const;
  const emails = Object.fromEntries(names.map((n) => [n, uniqueEmail(`dc-${n}`)])) as Record<(typeof names)[number], string>;
  try {
    await seedUser(emails.admin, PW, 'ADMIN', 'Counts Admin', org.id);
    const mentor = await seedUser(emails.mentor, PW, 'MENTOR', 'Counts Mentor', org.id);
    const goneMentor = await seedUser(emails['gone-mentor'], PW, 'MENTOR', 'Gone Mentor', org.id);
    await prisma.user.update({ where: { id: goneMentor.id }, data: { isActive: false } });
    const past = new Date(Date.now() - 5 * DAY);
    const add = async (key: 'late' | 'hired' | 'pooled' | 'archived' | 'ontime', fullName: string, stage: 'INTERVIEW_PENDING_250' | 'HIRED_660', deadline: Date, person: object = {}) => {
      const u = await seedUser(emails[key], PW, 'MENTEE', fullName, org.id);
      await prisma.user.update({ where: { id: u.id }, data: person });
      await prisma.mentorshipRelation.create({
        data: { orgId: org.id, mentorId: mentor.id, menteeId: u.id, pipelineStatus: stage, stageDeadline: deadline },
      });
      return u;
    };
    const late = await add('late', 'Late Lale', 'INTERVIEW_PENDING_250', past);
    await add('hired', 'Hired Hakan', 'HIRED_660', past);
    await add('pooled', 'Pooled Pia', 'INTERVIEW_PENDING_250', past, { reEngageAt: new Date(Date.now() + 60 * DAY) });
    await add('archived', 'Archived Arno', 'INTERVIEW_PENDING_250', past, { isActive: false });
    await add('ontime', 'Ontime Olga', 'INTERVIEW_PENDING_250', new Date(Date.now() + 5 * DAY));

    await signInAndSettle(page, emails.admin, PW, '/admin');
    await page.context().addCookies([{ name: 'locale', value: 'en', url: baseURL! }]);
    const listed = await (await page.request.get('/api/candidates?status=overdue')).json();
    expect(listed.candidates.map((c: { id: string }) => c.id)).toEqual([late.id]);
    const aging = await (await page.request.get('/api/admin/analytics/aging')).json();
    expect(aging.overdueCount).toBe(1);

    await gotoSettled(page, '/admin');
    await expect(page.locator('main a[href="/admin/candidates"]').first()).toContainText('4');
    await expect(page.locator('main a[href="/admin/mentors"]').first()).toContainText('1');
    await expect(page.getByTestId('dashboard-overdue')).toHaveText('Past the stage deadline1');
    await page.getByTestId('dashboard-overdue').click();
    await page.waitForURL(/status=overdue/);
    await expect(page.getByTestId('candidates-status-filter-chip')).toContainText('Past the stage deadline');
    const list = page.getByTestId('candidates-desktop-list');
    await expect(list.getByText('Late Lale', { exact: true })).toBeVisible();
    await expect(list.getByText('Hired Hakan', { exact: true })).toHaveCount(0);

    // A stage bar counts pairings, archived people included: the tab says where they are.
    await gotoSettled(page, '/admin/candidates?status=INTERVIEW_PENDING_250');
    await expect(page.getByTestId('candidates-tab-archived')).toHaveText('Archived (1)');
    await page.getByTestId('candidates-tab-archived').click();
    await expect(list.getByText('Archived Arno', { exact: true })).toBeVisible();
    await expect(page.getByTestId('candidates-tab-archived')).toHaveText('Archived (1)');
  } finally {
    for (const e of Object.values(emails)) await cleanupByEmail(e);
    await prisma.organization.deleteMany({ where: { id: org.id } }).catch(() => {});
  }
});
