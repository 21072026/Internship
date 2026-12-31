import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';
import { addUtcWeeks, utcWeekStart } from '../src/lib/week';

// A report could only be written in its own week: one that was forgotten, or
// sent back after the week had ended, was a dead end for the intern.

const emails: string[] = [];
let orgId = '';
test.afterAll(async () => {
  for (const email of emails) await cleanupByEmail(email).catch(() => {});
  if (orgId) await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
  await prisma.$disconnect();
});

test('an intern writes a forgotten week and corrects one that was sent back', async ({ page }) => {
  const [mentorEmail, menteeEmail] = [uniqueEmail('open-weeks-mentor'), uniqueEmail('open-weeks-mentee')];
  emails.push(menteeEmail, mentorEmail);
  const mentor = await seedUser(mentorEmail, 'OpenWeeks123', 'MENTOR', 'Open Weeks Mentor');
  const mentee = await seedUser(menteeEmail, 'OpenWeeks123', 'MENTEE', 'Open Weeks Mentee');
  const week = (offset: number) => addUtcWeeks(utcWeekStart(new Date()), offset);
  const day = (offset: number) => week(offset).toISOString().slice(0, 10);
  orgId = (await prisma.organization.create({ data: { name: `Open weeks ${Date.now()}`, slug: `open-weeks-${Date.now()}` } })).id;
  await prisma.user.updateMany({ where: { id: { in: [mentor.id, mentee.id] } }, data: { orgId } });
  const relation = await prisma.mentorshipRelation.create({
    data: { orgId, mentorId: mentor.id, menteeId: mentee.id, status: 'ACTIVE', pipelineStatus: 'INTERNSHIP_IN_PROGRESS_450', startDate: week(-3) },
  });
  const report = (offset: number) => prisma.weeklyReport.findUnique({ where: { relationId_weekStart: { relationId: relation.id, weekStart: week(offset) } } });
  await prisma.weeklyReport.createMany({
    data: [
      { orgId, relationId: relation.id, weekStart: week(-3), summary: 'Approved week', status: 'APPROVED' },
      { orgId, relationId: relation.id, weekStart: week(-1), summary: 'Too short', status: 'CHANGES_REQUESTED', mentorComment: 'Please name the ticket.' },
    ],
  });

  await signInAndSettle(page, menteeEmail, 'OpenWeeks123', '/portal');
  await page.goto('/portal/goals');
  const weeks = page.getByTestId('open-report-week');
  const summary = page.getByTestId('weekly-report-summary');
  await expect(weeks).toHaveCount(2);

  // What is typed for one week survives a look at another.
  await summary.fill('This week so far');
  await page.getByTestId('weekly-report-continue').click();
  await expect(summary).toHaveValue('Too short');
  await expect(page.getByTestId('current-weekly-report')).toContainText('Please name the ticket.');
  await summary.fill('Fixed the login ticket');
  await page.getByTestId('weekly-report-submit').click();
  await expect(weeks).toHaveCount(1);
  await expect(summary).toHaveValue('This week so far');
  expect(await report(-1)).toMatchObject({ status: 'SUBMITTED', summary: 'Fixed the login ticket', mentorComment: null });

  // The forgotten week, first as a draft.
  await weeks.click();
  await expect(summary).toHaveValue('');
  await summary.fill('What I did two weeks ago');
  await page.getByTestId('weekly-report-save-draft').click();
  await expect.poll(async () => (await report(-2))?.status).toBe('DRAFT');
  await expect(summary).toHaveValue('What I did two weeks ago');
  await page.getByTestId('weekly-report-submit').click();
  await expect(page.getByTestId('open-report-weeks')).toHaveCount(0);
  expect((await report(-2))?.status).toBe('SUBMITTED');
  expect(await report(0)).toBeNull();

  // Only an owed week can be written after the fact: not one before the
  // internship, not one to come, not a date that does not exist, not one that is there.
  const post = async (weekStart: string) => {
    const answer = await page.request.post('/api/weekly-reports', { data: { relationId: relation.id, summary: 'x', weekStart } });
    return [answer.status(), (await answer.json()).code];
  };
  expect(await post(day(-4))).toEqual([409, 'week_not_open']);
  expect(await post(day(1))).toEqual([409, 'week_not_open']);
  expect(await post(`${day(-2).slice(0, 8)}32`)).toEqual([400, undefined]);
  expect(await post(day(-3))).toEqual([409, 'weekly_report_exists']);
});
