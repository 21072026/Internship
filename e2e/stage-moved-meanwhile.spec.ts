import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';

// #4914: a stage chosen on a screen that is behind does not take back what a
// colleague did in the meantime. The screen says so and shows where it stands.
const PW = 'StageMeanwhile123';
const mentorEmail = uniqueEmail('stage-meanwhile-mentor');
const adminEmail = uniqueEmail('stage-meanwhile-admin');
const menteeEmail = uniqueEmail('stage-meanwhile-mentee');
const NAME = `Meanwhile ${Date.now().toString(36)}`;
let relationId = '';
let menteeId = '';

test.beforeAll(async () => {
  const mentor = await seedUser(mentorEmail, PW, 'MENTOR', 'Meanwhile Mentor');
  await seedUser(adminEmail, PW, 'ADMIN', 'Meanwhile Admin');
  menteeId = (await seedUser(menteeEmail, PW, 'MENTEE', NAME)).id;
  relationId = (await prisma.mentorshipRelation.create({ data: { mentorId: mentor.id, menteeId } })).id;
});

test.beforeEach(async () => {
  await putAt('APPROVAL_PENDING_220');
});

test.afterAll(async () => {
  for (const email of [menteeEmail, mentorEmail, adminEmail]) await cleanupByEmail(email);
  await prisma.$disconnect();
});

const putAt = (pipelineStatus: string) => prisma.mentorshipRelation.update({ where: { id: relationId }, data: { pipelineStatus } });
const stageNow = async () => (await prisma.mentorshipRelation.findUniqueOrThrow({ where: { id: relationId } })).pipelineStatus;
const SAID = 'Not moved: somebody changed this record in the meantime.';

test('the candidate page refuses, says where the record is and then moves it', async ({ page }) => {
  await signInAndSettle(page, adminEmail, PW, '/admin');
  await page.goto(`/admin/candidates/${menteeId}`);
  const select = page.getByTestId('stage-select');
  await expect(select).toHaveValue('APPROVAL_PENDING_220');
  await putAt('INTERNSHIP_IN_PROGRESS_450');

  await select.selectOption('INTERVIEW_PENDING_250');
  await expect(page.getByTestId('toast-stack')).toContainText(SAID);
  await expect(page.getByTestId('toast-stack')).toContainText('Internship in progress');
  await expect(select).toHaveValue('INTERNSHIP_IN_PROGRESS_450');
  expect(await stageNow()).toBe('INTERNSHIP_IN_PROGRESS_450');
  expect(await prisma.statusChange.count({ where: { relationId } })).toBe(0);

  await expect(select).toBeEnabled();
  await select.selectOption('INTERVIEW_PENDING_250');
  await expect.poll(stageNow).toBe('INTERVIEW_PENDING_250');
});

test("the mentor's mentee page says it next to the stage", async ({ page }) => {
  await signInAndSettle(page, mentorEmail, PW, '/mentor');
  await page.goto(`/mentor/mentees/${relationId}`);
  const select = page.getByTestId('stage-select');
  await expect(select).toHaveValue('APPROVAL_PENDING_220');
  await putAt('INTERNSHIP_IN_PROGRESS_450');
  await select.selectOption('INTERVIEW_PENDING_250');
  await expect(page.getByRole('alert').filter({ hasText: SAID })).toBeVisible();
  await expect(select).toHaveValue('INTERNSHIP_IN_PROGRESS_450');
  expect(await stageNow()).toBe('INTERNSHIP_IN_PROGRESS_450');
});

for (const [who, email, home, board] of [
  ['mentor', mentorEmail, '/mentor', '/mentor/board'],
  ['admin', adminEmail, '/admin', '/admin/board'],
] as const) {
  test(`the ${who} board puts the card where the colleague put it, also on Undo`, async ({ page }) => {
    await signInAndSettle(page, email, PW, home);
    await page.goto(`${board}?q=${encodeURIComponent(NAME)}`);
    const card = page.getByTestId('board-card').filter({ hasText: NAME });
    const column = (stage: string) => page.getByTestId(`board-column-${stage}`);
    await expect(column('APPROVAL_PENDING_220').getByText(NAME)).toBeVisible();
    await putAt('INTRODUCTION_PENDING_270');

    await card.dragTo(column('INTERVIEW_PENDING_250'));
    await expect(page.getByTestId('toast-stack')).toContainText(SAID);
    await expect(column('INTRODUCTION_PENDING_270').getByText(NAME)).toBeVisible();
    expect(await stageNow()).toBe('INTRODUCTION_PENDING_270');

    // A move that is up to date goes through; its Undo is held to the same rule.
    await card.dragTo(column('INTERVIEW_PENDING_250'));
    await expect.poll(stageNow).toBe('INTERVIEW_PENDING_250');
    await putAt('INTRODUCTION_PENDING_270');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(column('INTRODUCTION_PENDING_270').getByText(NAME)).toBeVisible();
    expect(await stageNow()).toBe('INTRODUCTION_PENDING_270');
  });
}

test('two moves sent at the same moment: one wins, the other is told', async ({ page }) => {
  await signInAndSettle(page, mentorEmail, PW, '/mentor');
  const before = await prisma.statusChange.count({ where: { relationId } });
  const move = (pipelineStatus: string) =>
    page.request.put(`/api/mentorship/${relationId}`, { data: { pipelineStatus, expectedStage: 'APPROVAL_PENDING_220' } });
  const answers = await Promise.all([move('INTERVIEW_PENDING_250'), move('INTRODUCTION_PENDING_270')]);
  expect(answers.map((r) => r.status()).sort()).toEqual([200, 409]);
  const refused = await answers.find((r) => r.status() === 409)!.json();
  expect(refused.code).toBe('stage_moved_meanwhile');
  expect(refused.currentStage).toBe(await stageNow());
  expect(await prisma.statusChange.count({ where: { relationId } })).toBe(before + 1);
});
