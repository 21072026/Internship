import { test, expect, type Page } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { gotoSettled, signInAndSettle } from './helpers/auth';
import { acceptConfirmDialog, cancelConfirmDialog } from './helpers/confirm';

// The boxes on the daily pages (candidate, mentor, company): one that could not
// be read says so and can be read again, a cut list says it is cut, what is
// taken back asks first, and one meeting's notes are one note.

const PASSWORD = 'SilentDaily123';
const stamp = `${Date.now().toString(36)}${Math.round(Math.random() * 1e4)}`;
const mentorEmail = uniqueEmail('silent-daily-mentor');
const menteeEmail = uniqueEmail('silent-daily-mentee');
const companyEmail = uniqueEmail('silent-daily-company');
const poolEmail = uniqueEmail('silent-daily-pool');
const DAY = 86_400_000;
let orgId = '';
let companyId = '';
let mentorId = '';
let menteeId = '';
let poolId = '';
let relationId = '';

test.beforeAll(async () => {
  orgId = (await prisma.organization.create({ data: { name: `Silent Daily ${stamp}`, slug: `silent-daily-${stamp}` } })).id;
  companyId = (await prisma.company.create({ data: { name: `Silent Daily Co ${stamp}`, orgId } })).id;
  mentorId = (await seedUser(mentorEmail, PASSWORD, 'MENTOR', 'Silent Daily Mentor', orgId)).id;
  await prisma.user.update({ where: { id: mentorId }, data: { mentorOnboardingSeenAt: new Date(), mentorCapacity: 10, acceptingMentees: true } });
  menteeId = (await seedUser(menteeEmail, PASSWORD, 'MENTEE', 'Silent Daily Mentee', orgId)).id;
  poolId = (await seedUser(poolEmail, PASSWORD, 'MENTEE', 'Silent Daily Pool', orgId)).id;
  const companyUser = await seedUser(companyEmail, PASSWORD, 'COMPANY', 'Silent Daily Company', orgId);
  await prisma.user.update({ where: { id: companyUser.id }, data: { companyId } });
  relationId = (await prisma.mentorshipRelation.create({ data: { mentorId, menteeId, companyId, orgId, pipelineStatus: 'INTERVIEW_PENDING_250' } })).id;
});

test.afterAll(async () => {
  await prisma.candidateOutreach.deleteMany({ where: { companyId } }).catch(() => {});
  await prisma.mentorOffer.deleteMany({ where: { mentorId } }).catch(() => {});
  await prisma.personalNote.deleteMany({ where: { userId: menteeId } }).catch(() => {});
  await prisma.mentorshipRelation.deleteMany({ where: { orgId } }).catch(() => {});
  for (const email of [companyEmail, poolEmail, menteeEmail, mentorEmail]) await cleanupByEmail(email).catch(() => {});
  await prisma.company.delete({ where: { id: companyId } }).catch(() => {});
  await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
  await prisma.$disconnect();
});

/** GET requests to `url` answer 500 until `restore()`; everything else passes. */
async function breakReads(page: Page, url: RegExp) {
  let down = true;
  await page.route(url, (route) =>
    down && route.request().method() === 'GET'
      ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' })
      : route.fallback());
  return { restore: () => { down = false; } };
}

/** On one page: every named box says it could not be read, and a retry clears it. */
async function saysAndRecovers(page: Page, path: string, boxes: [RegExp, string][]) {
  const reads = [];
  for (const [url] of boxes) reads.push(await breakReads(page, url));
  await gotoSettled(page, path);
  for (const [, id] of boxes) await expect(page.getByTestId(id), `${path} ${id}`).toBeVisible();
  for (const read of reads) read.restore();
  for (const [, id] of boxes) {
    await page.getByTestId(`${id}-retry`).click();
    await expect(page.getByTestId(id), `${path} ${id} after retry`).toHaveCount(0);
  }
}

test('the candidate\'s boxes say when they could not be read', async ({ page }) => {
  await signInAndSettle(page, menteeEmail, PASSWORD, '/portal');
  await saysAndRecovers(page, '/portal', [[/\/api\/referral$/, 'referral-error']]);
  await saysAndRecovers(page, '/portal/goals', [
    [/\/api\/interview-prep$/, 'interview-prep-error'],
    [/\/api\/interview-prep\/session$/, 'practice-interview-error'],
  ]);
  await saysAndRecovers(page, '/account', [
    [/\/api\/kudos\?/, 'kudos-received-error'],
    [/\/api\/integrations\/chat\/identity$/, 'chat-connections-error'],
  ]);
  await saysAndRecovers(page, '/portal/profile', [
    [/\/api\/profile\/digest$/, 'profile-digest-error'],
  ]);
});

test('the mentor\'s and the company\'s boxes say when they could not be read', async ({ page }) => {
  test.slow();
  await signInAndSettle(page, mentorEmail, PASSWORD, '/mentor');
  await saysAndRecovers(page, '/mentor', [
    [/\/api\/mentee-onboarding$/, 'mentee-onboarding-error'],
    [/\/api\/referral$/, 'referral-error'],
  ]);
  await saysAndRecovers(page, `/mentor/mentees/${relationId}`, [[/\/api\/ai\/artifacts\?/, 'shared-ai-artifacts-error']]);
  await saysAndRecovers(page, '/mentor/interview-requests', [[/\/api\/interview-requests\?/, 'interview-requests-error']]);

  await page.context().clearCookies();
  await signInAndSettle(page, companyEmail, PASSWORD, '/company');
  await saysAndRecovers(page, '/company', [[/\/api\/company\/onboarding$/, 'company-onboarding-error']]);
});

test('talent pool: no request button while the earlier requests are unknown', async ({ page }) => {
  const pool = { candidates: [{ id: poolId, fullName: 'Silent Daily Pool', skills: [] }], total: 1 };
  await page.route(/\/api\/company\/talent-pool\?/, (route) => route.fulfill({ json: pool }));
  const requestedById = (await prisma.user.findFirstOrThrow({ where: { email: companyEmail }, select: { id: true } })).id;
  await prisma.candidateOutreach.create({ data: { orgId, companyId, menteeId: poolId, requestedById, source: 'TALENT_POOL', status: 'PENDING' } });

  await signInAndSettle(page, companyEmail, PASSWORD, '/company');
  const asked = await breakReads(page, /\/api\/company\/outreach$/);
  await gotoSettled(page, '/company/talent-pool');
  await expect(page.getByTestId('talent-pool-intros-error')).toBeVisible();
  await expect(page.getByText('Silent Daily Pool')).toBeVisible();
  await expect(page.getByTestId(`talent-pool-intro-open-${poolId}`)).toHaveCount(0);

  asked.restore();
  await page.getByTestId('talent-pool-intros-error-retry').click();
  await expect(page.getByTestId(`talent-pool-intro-status-${poolId}`)).toContainText(/waiting/i);
  await expect(page.getByTestId(`talent-pool-intro-open-${poolId}`)).toHaveCount(0);
});

test('mentor offers: people behind the first fifty answered ones are listed, and withdrawing asks', async ({ page }) => {
  // Fifty who already have my offer or declined one, all older than the one left.
  const stampOf = (i: number) => new Date(Date.UTC(2020, 0, 1, 0, i));
  await prisma.user.createMany({
    data: Array.from({ length: 51 }, (_, i) => ({
      id: `silent-${stamp}-${i}`, email: `silent-${stamp}-${i}@example.com`, password: 'x', role: 'MENTEE' as const, orgId,
      fullName: `Silent Open ${i}`, skills: [], openToOffers: true, createdAt: stampOf(i),
    })),
  });
  await prisma.mentorOffer.createMany({
    data: Array.from({ length: 50 }, (_, i) => ({
      orgId, mentorId, menteeId: `silent-${stamp}-${i}`, status: i === 0 ? ('PENDING' as const) : ('DECLINED' as const),
      expiresAt: new Date(Date.now() + 10 * DAY), createdAt: stampOf(i),
    })),
  });
  try {
    await signInAndSettle(page, mentorEmail, PASSWORD, '/mentor');
    await gotoSettled(page, '/mentor/offers');
    await expect(page.getByTestId(`mentor-offerable-silent-${stamp}-50`)).toBeVisible();
    await expect(page.getByTestId(`mentor-offerable-silent-${stamp}-49`)).toHaveCount(0);

    const offer = await prisma.mentorOffer.findFirstOrThrow({ where: { mentorId, status: 'PENDING' } });
    const withdraw = page.getByTestId(`mentor-offer-${offer.id}`).getByRole('button');
    await withdraw.click();
    await cancelConfirmDialog(page);
    expect((await prisma.mentorOffer.findUniqueOrThrow({ where: { id: offer.id } })).status).toBe('PENDING');
    await withdraw.click();
    await acceptConfirmDialog(page);
    await expect.poll(async () => (await prisma.mentorOffer.findUnique({ where: { id: offer.id } }))?.status).not.toBe('PENDING');
  } finally {
    await prisma.mentorOffer.deleteMany({ where: { mentorId } });
    await prisma.user.deleteMany({ where: { id: { startsWith: `silent-${stamp}-` } } });
  }
});

test('an invitation and a time away are taken back only after a yes', async ({ page }) => {
  await signInAndSettle(page, mentorEmail, PASSWORD, '/mentor');
  await gotoSettled(page, '/mentor/invite');
  await page.getByTestId('mentor-invite-label').fill('Career fair');
  await page.getByTestId('mentor-invite-submit').click();
  await expect(page.getByTestId('mentor-invite-success')).toBeVisible();
  const mine = () => prisma.invitationToken.count({ where: { label: 'Career fair', orgId } });
  expect(await mine()).toBe(1);
  const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
  await cancel.click();
  await cancelConfirmDialog(page);
  expect(await mine()).toBe(1);
  await cancel.click();
  await acceptConfirmDialog(page);
  await expect.poll(mine).toBe(0);

  await prisma.availabilityException.create({ data: { mentorId, startDate: new Date(Date.now() + 3 * DAY), endDate: new Date(Date.now() + 5 * DAY) } });
  const away = () => prisma.availabilityException.count({ where: { mentorId } });
  await gotoSettled(page, '/mentor/availability');
  const remove = page.getByTestId('availability-away').locator('li').getByRole('button');
  await remove.click();
  await cancelConfirmDialog(page);
  expect(await away()).toBe(1);
  await remove.click();
  await acceptConfirmDialog(page);
  await expect.poll(away).toBe(0);
});

test('typing on while the first save is on its way still makes one note', async ({ page, context }) => {
  // The browser without an always-on-top window: the notes open in a popup.
  await context.addInitScript(() => {
    // @ts-expect-error: removing a real API on purpose.
    delete window.documentPictureInPicture;
  });
  await signInAndSettle(page, menteeEmail, PASSWORD, '/portal');
  await gotoSettled(page, '/portal/notes');

  // The first POST answers only when the test lets it.
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  let posts = 0;
  await context.route(/\/api\/notes$/, async (route) => {
    if (route.request().method() === 'POST') {
      posts++;
      await held;
    }
    await route.continue();
  });

  const [popup] = await Promise.all([context.waitForEvent('page'), page.getByTestId('open-notes-window').click()]);
  const text = popup.getByTestId('floating-notes-textarea');
  const saveNow = popup.getByRole('button', { name: /save now/i });
  await text.fill('First line');
  await saveNow.click();
  await expect.poll(() => posts).toBe(1);
  await text.fill('First line and the second');
  await saveNow.click();
  release();

  const bodies = async () => (await prisma.personalNote.findMany({ where: { userId: menteeId }, select: { body: true } })).map((n) => n.body);
  await expect.poll(bodies).toEqual(['First line and the second']);
  await popup.close();
  await expect.poll(bodies).toEqual(['First line and the second']);
  expect(posts).toBe(1);
});
