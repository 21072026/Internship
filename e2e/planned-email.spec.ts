import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';
import { acceptConfirmDialog } from './helpers/confirm';
import { defaultOrgId } from '../src/lib/defaultOrg';
import { sendPlannedEmail } from '../src/lib/plannedEmail';

// "Send later" in the e-mail to mentees: the plan is listed and can be called
// off; at its time it asks again who may write and whose pair still stands.

const PASSWORD = 'PlannedMail123!';
const made: string[] = [];
let orgId: string;

const person = async (tag: string, role: 'MENTOR' | 'MENTEE') => {
  const email = uniqueEmail(`planned-${tag}`);
  made.push(email);
  return seedUser(email, PASSWORD, role, `Planned ${tag}`, orgId);
};
const pairOf = (mentorId: string, menteeId: string) =>
  prisma.mentorshipRelation.create({ data: { mentorId, menteeId, orgId, status: 'ACTIVE' } });
const mailsTo = (relationId: string) => prisma.interactionLog.count({ where: { relationId, type: 'Email' } });

test.beforeAll(async () => { orgId = await defaultOrgId(); });

test.afterAll(async () => {
  for (const email of made) await cleanupByEmail(email);
  await prisma.$disconnect();
});

test('an e-mail is planned, listed and called off, and its text comes back', async ({ page }) => {
  const mentor = await person('mentor', 'MENTOR');
  const mentee = await person('mentee', 'MENTEE');
  const pair = await pairOf(mentor.id, mentee.id);
  await signInAndSettle(page, mentor.email, PASSWORD, '/mentor');
  await page.goto('/mentor/email');

  await page.getByRole('checkbox', { name: /Planned mentee/ }).check();
  await page.getByTestId('email-subject').fill('See you in spring');
  await page.getByTestId('email-body').fill('Hello {name}');
  await page.getByTestId('email-send-at').fill('2020-01-01T09:00');
  await page.getByTestId('email-send').click();
  await acceptConfirmDialog(page);
  await expect(page.getByTestId('email-result')).toContainText('a year ahead');

  const soon = new Date(Date.now() + 30 * 24 * 3600_000).toISOString().slice(0, 16);
  await page.getByTestId('email-send-at').fill(soon);
  await expect(page.getByTestId('email-send')).toHaveText('Schedule e-mail');
  await page.getByTestId('email-send').click();
  await acceptConfirmDialog(page);
  await expect(page.getByTestId('planned-emails')).toContainText('See you in spring');
  const plan = await prisma.plannedEmail.findFirstOrThrow({ where: { senderId: mentor.id } });
  expect(plan.pairs).toEqual([{ id: pair.id, status: 'ACTIVE' }]);
  expect(await mailsTo(pair.id)).toBe(0);
  // Not due: the job leaves it alone.
  expect(await sendPlannedEmail(plan.id)).toEqual({ sent: 0, left: 0 });

  // Another mentor neither sees it nor can call it off.
  const other = await person('other', 'MENTOR');
  const theirs = await page.context().browser()!.newContext();
  const otherPage = await theirs.newPage();
  await signInAndSettle(otherPage, other.email, PASSWORD, '/mentor');
  expect((await (await otherPage.request.get('/api/mentor/email/planned')).json()).planned).toEqual([]);
  expect((await otherPage.request.delete(`/api/mentor/email/planned/${plan.id}`)).status()).toBe(404);
  await theirs.close();

  await page.getByTestId(`planned-email-cancel-${plan.id}`).click();
  await acceptConfirmDialog(page);
  await expect(page.getByTestId('planned-emails')).toHaveCount(0);
  await expect(page.getByTestId('email-subject')).toHaveValue('See you in spring');
  expect(await prisma.plannedEmail.count({ where: { id: plan.id } })).toBe(0);
});

test('at its time it reaches the pairs that still stand, each once', async () => {
  const mentor = await person('due-mentor', 'MENTOR');
  const [stays, ends, moves] = await Promise.all(['stays', 'ends', 'moves'].map((tag) => person(tag, 'MENTEE')));
  const colleague = await person('colleague', 'MENTOR');
  const pairs: { id: string }[] = [];
  for (const mentee of [ends, moves, stays]) pairs.push(await pairOf(mentor.id, mentee.id));
  const plan = (senderId: string) => prisma.plannedEmail.create({
    data: {
      orgId, senderId, scheduledAt: new Date(Date.now() - 1000),
      pairs: pairs.map((p) => ({ id: p.id, status: 'ACTIVE' })),
      content: { canonical: { subject: 'Hello {name}', body: 'From {sender}' }, variants: {} },
    },
  });
  await prisma.mentorshipRelation.update({ where: { id: pairs[0].id }, data: { status: 'COMPLETED' } });
  await prisma.mentorshipRelation.update({ where: { id: pairs[1].id }, data: { mentorId: colleague.id } });

  const row = await plan(mentor.id);
  // Two runs at once share the list: nobody is written to twice.
  const runs = await Promise.all([sendPlannedEmail(row.id), sendPlannedEmail(row.id)]);
  expect(runs[0].sent + runs[1].sent).toBe(1);
  expect(await Promise.all(pairs.map((p) => mailsTo(p.id)))).toEqual([0, 0, 1]);
  const log = await prisma.interactionLog.findFirstOrThrow({ where: { relationId: pairs[2].id, type: 'Email' } });
  expect(log).toMatchObject({ authorId: mentor.id, notes: 'Hello Planned stays — From Planned due-mentor' });
  expect(await sendPlannedEmail(row.id)).toEqual({ sent: 0, left: 0 });

  // Somebody whose account was closed since sends nothing; the plan says so.
  const late = await plan(mentor.id);
  await prisma.user.update({ where: { id: mentor.id }, data: { isActive: false } });
  expect(await sendPlannedEmail(late.id)).toEqual({ sent: 0, left: 0 });
  expect((await prisma.plannedEmail.findUniqueOrThrow({ where: { id: late.id } })).failedAs).toBe('sender');
  expect(await mailsTo(pairs[2].id)).toBe(1);
});
