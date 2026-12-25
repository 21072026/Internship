import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { gotoSettled, signInAndSettle } from './helpers/auth';
import { addUtcWeeks, utcWeekStart } from '../src/lib/week';

// #4198: a mentee's notification opens the page its panel lives on, a failed
// read is never "nothing here yet", and the weekly report form says what is
// missing next to the button that was pressed.

const PASSWORD = 'PortalPanels123';
const mentorEmail = uniqueEmail('panel-links-mentor');
const menteeEmail = uniqueEmail('panel-links-mentee');
let orgId = '';
let relationId = '';
let mentorId = '';
let menteeId = '';

test.beforeAll(async () => {
  const org = await prisma.organization.create({ data: { name: `Panel links ${Date.now()}`, slug: `panel-links-${Date.now()}` } });
  orgId = org.id;
  mentorId = (await seedUser(mentorEmail, PASSWORD, 'MENTOR', 'Panel Mentor')).id;
  menteeId = (await seedUser(menteeEmail, PASSWORD, 'MENTEE', 'Panel Mentee')).id;
  await prisma.user.updateMany({ where: { id: { in: [mentorId, menteeId] } }, data: { orgId } });
  relationId = (await prisma.mentorshipRelation.create({
    data: { orgId, mentorId, menteeId, status: 'ACTIVE', pipelineStatus: 'INTERNSHIP_IN_PROGRESS_450' },
  })).id;
});

test.afterAll(async () => {
  await prisma.mentorshipRelation.deleteMany({ where: { id: relationId } });
  await Promise.all([mentorEmail, menteeEmail].map((email) => cleanupByEmail(email).catch(() => {})));
  await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
  await prisma.$disconnect();
});

const linkOf = async (userId: string, type: string) =>
  (await prisma.notification.findFirst({ where: { userId, type }, orderBy: { createdAt: 'desc' } }))?.link;

test('what the mentor does opens the panel it is about, not the dashboard', async ({ page }) => {
  await signInAndSettle(page, mentorEmail, PASSWORD, '/mentor');
  expect((await page.request.post('/api/questions', { data: { relationId, question: 'How far are you?' } })).status()).toBe(201);
  expect((await page.request.post('/api/evaluations', { data: { relationId, scores: { communication: 4 } } })).status()).toBe(201);
  expect((await page.request.post('/api/kudos', { data: { relationId, recipientId: menteeId, reason: 'Great demo' } })).status()).toBe(201);
  const asked = await prisma.meetingRequest.create({
    data: { relationId, requestedById: menteeId, topic: 'CV review', proposedAt: new Date(Date.now() + 5 * 86_400_000) },
  });
  expect((await page.request.patch(`/api/meeting-requests/${asked.id}`, { data: { action: 'decline' } })).status()).toBe(200);

  await expect.poll(() => linkOf(menteeId, 'question.asked')).toBe('/portal/requests#questions');
  await expect.poll(() => linkOf(menteeId, 'evaluation.added')).toBe('/portal/goals#evaluations');
  await expect.poll(() => linkOf(menteeId, 'kudo.received')).toBe('/portal/goals#kudos');
  await expect.poll(() => linkOf(menteeId, 'meeting_request.declined')).toBe('/portal/requests#meeting-requests');
});

test('every one of those links names a panel that is on its page', async ({ page }) => {
  await signInAndSettle(page, menteeEmail, PASSWORD, '/portal');
  await gotoSettled(page, '/portal/goals');
  for (const id of ['evaluations', 'weekly-reports', 'kudos']) await expect(page.locator(`#${id}`)).toHaveCount(1);
  await gotoSettled(page, '/portal/requests');
  for (const id of ['questions', 'meeting-requests']) await expect(page.locator(`#${id}`)).toHaveCount(1);
});

test('a panel that could not load says so and loads on retry', async ({ page }) => {
  await signInAndSettle(page, menteeEmail, PASSWORD, '/portal');
  await prisma.goal.create({ data: { relationId, title: 'Finish the portfolio', createdByRole: 'MENTOR' } });
  let down = true;
  await page.route(/\/api\/(goals|weekly-reports)\?/, (route) => (down ? route.abort() : route.continue()));
  await gotoSettled(page, '/portal/goals');
  const goals = page.getByTestId('goals-panel');
  await expect(goals.getByTestId('goals-load-error')).toBeVisible();
  await expect(goals).not.toContainText('No goals');
  const reports = page.getByTestId('weekly-reports-panel');
  await expect(reports.getByTestId('weekly-reports-load-error')).toBeVisible();
  // No compose form over an unknown week: it could overwrite a saved draft.
  await expect(reports.getByTestId('weekly-report-summary')).toHaveCount(0);

  down = false;
  await goals.getByTestId('goals-load-error-retry').click();
  await expect(goals.getByText('Finish the portfolio')).toBeVisible();
  await expect(goals.getByTestId('goals-load-error')).toHaveCount(0);
  await reports.getByTestId('weekly-reports-load-error-retry').click();
  await expect(reports.getByTestId('weekly-report-summary')).toBeVisible();
});

test('the weekly report form says what is missing, and the mentor hears of the report', async ({ browser }) => {
  test.slow();
  const older = await prisma.weeklyReport.create({
    data: { orgId, relationId, weekStart: addUtcWeeks(utcWeekStart(new Date()), -1), summary: 'Last week', status: 'SUBMITTED' },
  });
  const menteePage = await (await browser.newContext()).newPage();
  const mentorPage = await (await browser.newContext()).newPage();
  try {
    await signInAndSettle(menteePage, menteeEmail, PASSWORD, '/portal');
    await gotoSettled(menteePage, '/portal/goals');
    const error = menteePage.getByTestId('weekly-report-form-error');
    await menteePage.getByTestId('weekly-report-submit').click();
    await expect(error).toHaveText('Write what you worked on before you submit the report.');
    await menteePage.getByTestId('weekly-report-summary').fill('Built the import');
    await menteePage.getByTestId('weekly-report-hours').fill('200');
    await menteePage.getByTestId('weekly-report-submit').click();
    await expect(error).toHaveText('Enter whole hours between 0 and 168.');
    await menteePage.getByTestId('weekly-report-hours').fill('38');

    // A draft is not a hand-in: the mentor hears nothing yet.
    await menteePage.getByTestId('weekly-report-save-draft').click();
    await expect(error).toHaveCount(0);
    await expect.poll(() => prisma.weeklyReport.count({ where: { relationId, status: 'DRAFT' } })).toBe(1);
    expect(await linkOf(mentorId, 'weekly_report_review.submitted')).toBeUndefined();
    await menteePage.getByTestId('weekly-report-submit').click();
    await expect(menteePage.getByTestId('weekly-report-submit')).toHaveCount(0);
    await expect.poll(() => linkOf(mentorId, 'weekly_report_review.submitted')).toBe(`/mentor/mentees/${relationId}?tab=reports`);

    // The mentor's link opens the reports tab; the refusal stands in the row.
    await signInAndSettle(mentorPage, mentorEmail, PASSWORD, '/mentor');
    await gotoSettled(mentorPage, `/mentor/mentees/${relationId}?tab=reports`);
    const row = mentorPage.getByTestId('weekly-report-row').filter({ hasText: 'Last week' });
    await row.getByRole('button', { name: 'Request changes' }).click();
    await expect(row.getByTestId('weekly-report-review-error')).toHaveText('Write a comment first: it tells the author what to change.');
    await expect(mentorPage.getByTestId('weekly-report-review-error')).toHaveCount(1);
    await row.getByRole('textbox').fill('Add the numbers');
    await row.getByRole('button', { name: 'Request changes' }).click();
    await expect(row).toContainText('Changes requested');
    expect((await prisma.weeklyReport.findUniqueOrThrow({ where: { id: older.id } })).mentorComment).toBe('Add the numbers');
    await expect.poll(() => linkOf(menteeId, 'weekly_report_review.changes')).toBe('/portal/goals#weekly-reports');
  } finally {
    await menteePage.context().close();
    await mentorPage.context().close();
  }
});
