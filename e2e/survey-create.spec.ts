import { test, expect } from '@playwright/test';
import { openNewItem } from './helpers/newItem';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';
import { acceptConfirmDialog } from './helpers/confirm';
import { createSurvey } from '../src/lib/surveys';
import { createSurveyInvitation } from '../src/lib/surveyTokens';

// A survey made from a built-in instrument (#1877): the admin picks it on
// /admin/surveys, the wording lands in all three languages, "open and send
// now" opens it and adds a MANUAL campaign, and the mailed link answers it
// signed out. An instrument that words its question differently for mentors is
// never one survey for both roles.

const PW = 'SurveyCreate123!';

test.describe('survey from an instrument', () => {
  const stamp = `${Date.now()}`;
  const admin = uniqueEmail('sc-admin');
  const mentee = uniqueEmail('sc-mentee');
  let orgId = '';
  let menteeId = '';

  test.beforeAll(async () => {
    orgId = (await prisma.organization.create({ data: { name: `SC Org ${stamp}`, slug: `sc-${stamp}` } })).id;
    await seedUser(admin, PW, 'ADMIN', `SC Admin ${stamp}`, orgId);
    menteeId = (await seedUser(mentee, PW, 'MENTEE', `SC Mentee ${stamp}`, orgId)).id;
  });

  test.afterAll(async () => {
    await prisma.surveyCampaign.deleteMany({ where: { orgId } });
    await prisma.survey.deleteMany({ where: { orgId } });
    for (const email of [admin, mentee]) await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: orgId } });
    await prisma.$disconnect();
  });

  test('a draft is opened from the list and sent by a trigger; an unused sending can be deleted', async ({ page }) => {
    const survey = await createSurvey(orgId, {
      key: `draft_${stamp}`,
      title: { en: 'Draft pulse' },
      audience: 'MENTEE',
      anonymity: 'CONFIDENTIAL',
      questions: [{ key: 'nps', type: 'NPS', labels: { en: 'Would you recommend us?' }, required: true }],
    });
    await signInAndSettle(page, admin, PW, '/admin');
    await page.goto('/admin/surveys');
    await openNewItem(page, 'survey-campaign-new');
    const form = page.getByTestId('survey-campaign-new-form');
    await form.getByLabel('When it goes out').selectOption('DAYS_AFTER_START');
    await form.getByLabel(/^Number of days/).fill('45');
    await form.getByTestId('survey-campaign-create').click();
    await expect(form).toHaveCount(0);
    const campaign = await prisma.surveyCampaign.findFirstOrThrow({ where: { surveyId: survey.id } });
    expect(campaign).toMatchObject({ orgId, name: 'Draft pulse', trigger: 'DAYS_AFTER_START', dayOffset: 45, everyDays: null, stageKey: null });
    const row = page.getByTestId(`survey-campaign-${campaign.id}`);
    await expect(row).toContainText('45 days after the start');
    await expect(row).toContainText('Survey is not open');

    const statusButton = page.getByTestId(`survey-status-${survey.id}`);
    await statusButton.click();
    await expect(row).not.toContainText('Survey is not open');
    expect((await prisma.survey.findUniqueOrThrow({ where: { id: survey.id } })).status).toBe('OPEN');
    await expect(statusButton).toHaveText('Close');
    await statusButton.click();
    await acceptConfirmDialog(page);
    await expect(statusButton).toHaveText('Open again');

    // Somebody was invited: the history stays. Nobody was: it may go.
    const send = await prisma.surveyCampaignSend.create({ data: { campaignId: campaign.id, userId: menteeId, periodKey: 'day:45' } });
    expect((await page.request.delete(`/api/admin/survey-campaigns/${campaign.id}`)).status()).toBe(409);
    await prisma.surveyCampaignSend.delete({ where: { id: send.id } });
    await row.getByTestId('survey-campaign-delete').click();
    await acceptConfirmDialog(page);
    await expect(row).toHaveCount(0);
    expect(await prisma.surveyCampaign.count({ where: { id: campaign.id } })).toBe(0);
    await prisma.survey.delete({ where: { id: survey.id } });
  });

  test('a survey is renamed, gets its days and its floor; opening it again clears a day that is over', async ({ page }) => {
    const survey = await createSurvey(orgId, {
      key: `window_${stamp}`,
      title: { en: 'Window pulse', tr: 'Pencere' },
      audience: 'MENTEE',
      anonymity: 'CONFIDENTIAL',
      questions: [{ key: 'nps', type: 'NPS', labels: { en: 'Would you recommend us?' }, required: true }],
    });
    const stored = () => prisma.survey.findUniqueOrThrow({ where: { id: survey.id } });
    await signInAndSettle(page, admin, PW, '/admin');
    await page.goto('/admin/surveys');
    await page.getByTestId(`survey-edit-${survey.id}`).click();
    const dialog = page.getByTestId('survey-edit');
    await dialog.getByTestId('survey-title-en').fill('Spring pulse');
    await dialog.getByTestId('survey-opens').fill('2099-03-01');
    await dialog.getByTestId('survey-closes').fill('2099-03-31');
    await dialog.getByTestId('survey-floor').fill('8');
    await dialog.getByTestId('survey-edit-save').click();
    await expect(dialog).toHaveCount(0);
    const row = page.getByTestId(`survey-row-${survey.id}`);
    await expect(row).toContainText('Spring pulse');
    expect(await stored()).toMatchObject({ title: { en: 'Spring pulse', tr: 'Pencere' }, minResponses: 8 });

    await page.getByTestId(`survey-status-${survey.id}`).click();
    await expect(page.getByTestId(`survey-window-${survey.id}`)).toHaveText('Not started yet');
    const url = `/api/admin/surveys/${survey.id}`;
    const wrong = await page.request.patch(url, { data: { closesAt: '2099-02-01T00:00:00.000Z' } });
    expect(wrong.status()).toBe(409);
    expect((await wrong.json()).code).toBe('survey_window_order');

    // Its last day is over: open, but nobody can answer, and the list says so.
    await prisma.survey.update({ where: { id: survey.id }, data: { opensAt: null, closesAt: new Date('2026-01-01T00:00:00Z') } });
    await page.reload();
    await expect(page.getByTestId(`survey-window-${survey.id}`)).toHaveText('Ended');
    await page.getByTestId(`survey-status-${survey.id}`).click();
    await acceptConfirmDialog(page);
    await expect(page.getByTestId(`survey-status-${survey.id}`)).toHaveText('Open again');
    expect((await stored()).closesAt).not.toBeNull();
    await page.getByTestId(`survey-status-${survey.id}`).click();
    await expect(page.getByTestId(`survey-status-${survey.id}`)).toHaveText('Close');
    expect(await stored()).toMatchObject({ status: 'OPEN', closesAt: null });
    await prisma.survey.delete({ where: { id: survey.id } });
  });

  test('an admin creates, opens and sends an instrument; the link answers it signed out', async ({ page }) => {
    await signInAndSettle(page, admin, PW, '/admin');
    await page.goto('/admin/surveys');
    await openNewItem(page, 'survey-create');
    const form = page.getByTestId('survey-create-form');
    await form.getByTestId('survey-create-instrument').selectOption('nps_only');
    // nps_only words nothing differently for mentors, so one survey may ask both.
    await form.getByTestId('survey-create-audience').selectOption('BOTH');
    await expect(form.getByTestId('survey-create-anonymity')).toHaveValue('ANONYMOUS');
    await form.getByTestId('survey-create-send-now').check();
    await form.getByTestId('survey-create-submit').click();
    await expect(form.getByTestId('survey-create-message')).toHaveAttribute('role', 'status');

    const survey = await prisma.survey.findFirstOrThrow({ where: { orgId }, include: { questions: true, campaigns: true } });
    expect(survey).toMatchObject({ templateKey: 'nps_only', key: 'nps_only', audience: 'BOTH', anonymity: 'ANONYMOUS', status: 'OPEN' });
    for (const q of survey.questions) {
      const labels = q.labels as Record<string, string>;
      expect(labels.en && labels.tr && labels.de).toBeTruthy();
    }
    expect(survey.campaigns).toHaveLength(1);
    expect(survey.campaigns[0]).toMatchObject({ trigger: 'MANUAL', active: true });
    await expect(page.getByTestId(`survey-row-${survey.id}`)).toBeVisible();

    // The campaign it made is listed, and can be paused, resumed and renamed there.
    const campaign = page.getByTestId(`survey-campaign-${survey.campaigns[0].id}`);
    const inDb = () => prisma.surveyCampaign.findUniqueOrThrow({ where: { id: survey.campaigns[0].id }, select: { active: true, name: true } });
    await campaign.getByTestId('survey-campaign-toggle').click();
    await expect.poll(async () => (await inDb()).active).toBe(false);
    await expect(campaign.getByTestId('survey-campaign-state')).toHaveText('Paused');
    await campaign.getByTestId('survey-campaign-toggle').click();
    await expect(campaign.getByTestId('survey-campaign-state')).toHaveText('Active');
    expect((await inDb()).active).toBe(true);
    await campaign.getByTestId('survey-campaign-rename').click();
    await campaign.getByTestId('survey-campaign-name').fill('Winter pulse');
    await campaign.getByTestId('survey-campaign-name-save').click();
    await expect(campaign).toContainText('Winter pulse');
    expect((await inDb()).name).toBe('Winter pulse');

    // What the dispatcher would mail; answered with no session.
    const invite = await createSurveyInvitation({ surveyId: survey.id, orgId, email: mentee, userId: menteeId, locale: 'en' });
    await page.context().clearCookies();
    await page.goto(`/s/${invite!.token}`);
    await page.getByTestId('survey-nps-10').click();
    await page.getByTestId('survey-submit').click();
    await expect(page.getByTestId('survey-thanks')).toBeVisible();
    expect(await prisma.surveyResponse.count({ where: { surveyId: survey.id } })).toBe(1);
  });

  test('an instrument with mentor wording is one survey per role; an unknown one is refused', async ({ page }) => {
    await signInAndSettle(page, admin, PW, '/admin');
    const post = (data: unknown) => page.request.post('/api/admin/surveys', { data });
    const both = await post({ templateKey: 'program_post', audience: 'BOTH' });
    expect(both.status()).toBe(400);
    expect((await both.json()).code).toBe('unsupported_template');
    expect((await post({ templateKey: 'no_such_instrument' })).status()).toBe(400);

    const mentee = await (await post({ templateKey: 'program_post', audience: 'MENTEE' })).json();
    const mentor = await (await post({ templateKey: 'program_post', audience: 'MENTOR' })).json();
    expect(mentee.survey).toMatchObject({ status: 'DRAFT', audience: 'MENTEE', anonymity: 'CONFIDENTIAL' });
    const outcome = (s: { questions: { key: string; labels: { en: string } }[] }) => s.questions.find((q) => q.key === 'outcome')!.labels.en;
    expect(outcome(mentor.survey)).not.toBe(outcome(mentee.survey));

    await page.goto('/admin/surveys');
    await openNewItem(page, 'survey-create');
    await page.getByTestId('survey-create-instrument').selectOption('program_post');
    await expect(page.getByTestId('survey-create-audience').locator('option')).toHaveCount(2);
  });
});
