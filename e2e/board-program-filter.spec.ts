import crypto from 'node:crypto';
import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, gotoSettled, signInViaApi } from './helpers/auth';

// The admin board's programme filter: applied by the server (cards and column
// counts), kept in the address, reached from a cohort's menu, and honest when
// it matches nobody. SYNTHETIC ONLY: a throwaway org.

const PW = 'ProgramBoard123!';
const STAMP = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
const emails = { admin: uniqueEmail('bp-admin'), mentor: uniqueEmail('bp-mentor'), one: uniqueEmail('bp-one'), two: uniqueEmail('bp-two'), next: uniqueEmail('bp-next') };
const ids: Record<string, string> = {};
let orgId = '';

test.beforeAll(async () => {
  orgId = (await prisma.organization.create({ data: { name: `Board Programme ${STAMP}`, slug: `board-programme-${STAMP}` } })).id;
  await seedUser(emails.admin, PW, 'ADMIN', 'BP Admin', orgId);
  const mentor = await seedUser(emails.mentor, PW, 'MENTOR', 'BP Mentor', orgId);
  ids.spring = (await prisma.cohort.create({ data: { orgId, name: `Spring ${STAMP}` } })).id;
  ids.empty = (await prisma.cohort.create({ data: { orgId, name: `Autumn ${STAMP}` } })).id;
  for (const [key, cohortId] of [['one', ids.spring], ['two', null]] as const) {
    const mentee = await seedUser(emails[key], PW, 'MENTEE', `BP Mentee ${key}`, orgId);
    await prisma.mentorshipRelation.create({ data: { orgId, mentorId: mentor.id, menteeId: mentee.id, cohortId, pipelineStatus: 'APPLICATION_100' } });
  }
});

test.afterAll(async () => {
  if (orgId) await prisma.mentorshipRelation.deleteMany({ where: { orgId } }).catch(() => {});
  if (orgId) await prisma.cohort.deleteMany({ where: { orgId } }).catch(() => {});
  for (const e of Object.values(emails)) await cleanupByEmail(e);
  if (orgId) await prisma.organization.deleteMany({ where: { id: orgId } }).catch(() => {});
  await prisma.$disconnect();
});

test('the board shows one programme, from the cohort menu and from its own filter', async ({ page }) => {
  test.slow();
  await signInAndSettle(page, emails.admin, PW, '/admin');
  await gotoSettled(page, '/admin/cohorts');
  await page.getByTestId(`cohort-actions-${ids.spring}`).click();
  await page.getByTestId(`cohort-board-${ids.spring}`).click();
  await page.waitForURL((u) => u.pathname === '/admin/board');

  const cards = page.getByTestId('board-card');
  const filter = page.getByTestId('board-program-filter');
  await expect(filter).toHaveValue(ids.spring);
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText('BP Mentee one');
  await expect(page.getByTestId('board-column-count-APPLICATION_100')).toHaveText('1');

  await filter.selectOption('unassigned');
  await expect(cards).toContainText('BP Mentee two');
  await expect.poll(() => new URL(page.url()).searchParams.get('program')).toBe('unassigned');

  // Nobody in it: the filter says so, never the invitation for a new tenant.
  await filter.selectOption(ids.empty);
  await expect(page.getByTestId('empty-no-matches')).toBeVisible();
  await expect(page.getByTestId('empty-admin-board')).toHaveCount(0);
  await page.getByTestId('empty-no-matches').getByRole('button').click();
  await expect(cards).toHaveCount(2);

  // A programme that is gone leaves the whole board, not an error.
  await gotoSettled(page, '/admin/board?program=gone');
  await expect(cards).toHaveCount(2);
  await expect(filter).toHaveValue('');
});

test('a handed-over person is on the board once, with the current mentor', async ({ page }) => {
  const before = await prisma.mentorshipRelation.findFirstOrThrow({ where: { orgId, cohortId: ids.spring } });
  const next = await seedUser(emails.next, PW, 'MENTOR', 'BP Next Mentor', orgId);
  await prisma.mentorshipRelation.update({ where: { id: before.id }, data: { status: 'COMPLETED', lifecycleState: 'ENDED_REASSIGNED' } });
  await prisma.mentorshipRelation.create({
    data: { orgId, mentorId: next.id, menteeId: before.menteeId, cohortId: ids.spring, pipelineStatus: before.pipelineStatus, previousRelationId: before.id },
  });
  await signInAndSettle(page, emails.admin, PW, '/admin');
  const board = await (await page.request.get(`/api/mentorship?view=board&program=${ids.spring}`)).json();
  expect(board.relations.map((r: { mentor: { id: string } }) => r.mentor.id)).toEqual([next.id]);
  expect(board.counts).toEqual({ APPLICATION_100: 1 });
});

test('the pair a re-match closed stands nowhere: one card, one count', async ({ page, playwright, baseURL }) => {
  const running = await prisma.mentorshipRelation.findFirstOrThrow({ where: { orgId, cohortId: null } });
  const email = uniqueEmail('bp-left');
  const left = await seedUser(email, PW, 'MENTOR', 'BP Left Mentor', orgId);
  // As mentorshipDecision.ts leaves it: its own state, no link to the new pair.
  const closed = await prisma.mentorshipRelation.create({
    data: { orgId, mentorId: left.id, menteeId: running.menteeId, cohortId: ids.empty, status: 'COMPLETED', lifecycleState: 'ENDED_REMATCHED', pipelineStatus: 'INTERVIEW_PENDING_250' },
  });
  try {
    await signInAndSettle(page, emails.admin, PW, '/admin');
    const board = await (await page.request.get('/api/mentorship?view=board')).json();
    expect(board.counts).toEqual({ APPLICATION_100: 2 });
    // Nor on the former mentor's own board.
    const own = await playwright.request.newContext({ baseURL });
    await signInViaApi(own, email, PW);
    expect((await (await own.get('/api/mentorship?current=1')).json()).relations).toEqual([]);
    expect((await (await own.get('/api/mentorship')).json()).relations).toHaveLength(1);
    await own.dispose();
    const { cohorts } = await (await page.request.get('/api/cohorts')).json();
    expect(cohorts.find((c: { id: string }) => c.id === ids.empty)).toMatchObject({ interns: 0, distribution: {} });
  } finally {
    await prisma.mentorshipRelation.delete({ where: { id: closed.id } });
    await cleanupByEmail(email);
  }
});

test('an announcement opens addressed to the cohort or the tag it was started from', async ({ page }) => {
  const person = await prisma.user.findFirstOrThrow({ where: { orgId, role: 'MENTEE' } });
  const tag = await prisma.tag.create({ data: { orgId, name: `Fair ${STAMP}`, users: { create: { userId: person.id } } } });
  try {
    await signInAndSettle(page, emails.admin, PW, '/admin');
    await gotoSettled(page, '/admin/cohorts');
    await page.getByTestId(`cohort-actions-${ids.spring}`).click();
    await page.getByTestId(`cohort-announce-${ids.spring}`).click();
    await page.waitForURL((u) => u.pathname === '/admin/announcements');
    await expect(page.getByTestId('audience-cohortIds').getByLabel(`Spring ${STAMP}`)).toBeChecked();
    await expect(page.getByTestId('audience-tagIds').getByLabel(tag.name)).not.toBeChecked();
    expect(new URL(page.url()).search).toBe('');

    await gotoSettled(page, '/admin/tags');
    await page.getByTestId(`tag-announce-${tag.id}`).click();
    await page.waitForURL((u) => u.pathname === '/admin/announcements');
    await expect(page.getByTestId('audience-tagIds').getByLabel(tag.name)).toBeChecked();
    await expect(page.getByTestId('audience-cohortIds').getByLabel(`Spring ${STAMP}`)).not.toBeChecked();
  } finally {
    await prisma.userTag.deleteMany({ where: { tagId: tag.id } });
    await prisma.tag.delete({ where: { id: tag.id } });
  }
});
