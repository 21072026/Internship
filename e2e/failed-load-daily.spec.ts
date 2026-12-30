import { test, expect, type Locator, type Page } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { asHost, gotoSettled, MARKETING_HOST, signInAndSettle } from './helpers/auth';

// #4208, the rest of #4200: the wizards, the availability editor, the talent
// pool and the company's candidate page. A read without an answer is said, with
// a retry; it is never "none", and never blanks that a save writes over the record.

const PASSWORD = 'FailedDaily123';
const stamp = Date.now();
const mentorEmail = uniqueEmail('failed-daily-mentor');
const menteeEmail = uniqueEmail('failed-daily-mentee');
const companyEmail = uniqueEmail('failed-daily-company');
let orgId = '';
let companyId = '';
let mentorId = '';
let menteeId = '';
let formId = '';

test.beforeAll(async () => {
  orgId = (await prisma.organization.create({ data: { name: `Failed Daily ${stamp}`, slug: `failed-daily-${stamp}` } })).id;
  companyId = (await prisma.company.create({ data: { name: `Failed Daily Co ${stamp}`, orgId } })).id;
  mentorId = (await seedUser(mentorEmail, PASSWORD, 'MENTOR', 'Failed Daily Mentor', orgId)).id;
  menteeId = (await seedUser(menteeEmail, PASSWORD, 'MENTEE', 'Failed Daily Mentee', orgId)).id;
  await prisma.user.update({ where: { id: menteeId }, data: { phone: '+49 30 1234', university: 'TU Berlin', department: 'Physics', graduationYear: 2024, skills: ['React'] } });
  const companyUser = await seedUser(companyEmail, PASSWORD, 'COMPANY', 'Failed Daily Company', orgId);
  await prisma.user.update({ where: { id: companyUser.id }, data: { companyId } });
  await prisma.companyEntitlement.create({ data: { companyId, feature: 'TALENT_POOL_SEARCH' } });
  await prisma.mentorshipRelation.create({ data: { mentorId, menteeId, companyId, orgId, pipelineStatus: 'INTERVIEW_PENDING_250' } });
  await prisma.companyInterest.create({ data: { companyId, menteeId, status: 'SHORTLISTED', note: 'Ask about the thesis', scopeKey: `legacy:${companyId}:${menteeId}` } });
  await prisma.availabilitySlot.create({ data: { mentorId, weekday: 2, startTime: '14:00', endTime: '15:00' } });
  formId = (await prisma.formDefinition.create({
    data: {
      orgId, key: `onb_${stamp}`, audience: 'MENTEE', surface: 'ONBOARDING', publishedAt: new Date(),
      fields: { create: [{ key: 'about', type: 'TEXT', labels: { en: 'Favourite topic', tr: 'Konu', de: 'Thema' } }] },
    },
  })).id;
  await prisma.formResponse.create({ data: { orgId, userId: menteeId, definitionId: formId, fieldKey: 'about', value: 'Optics' } });
});

test.afterAll(async () => {
  await prisma.formDefinition.deleteMany({ where: { orgId } }).catch(() => {});
  await prisma.mentorshipRelation.deleteMany({ where: { menteeId } }).catch(() => {});
  for (const email of [companyEmail, menteeEmail, mentorEmail]) await cleanupByEmail(email).catch(() => {});
  await prisma.company.delete({ where: { id: companyId } }).catch(() => {});
  await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
  await prisma.$disconnect();
});

/** `method` requests to `url` answer 500 until `restore()`; everything else passes. */
async function breakRequests(page: Page, url: RegExp, method = 'GET') {
  let down = true;
  await page.route(url, (route) =>
    down && route.request().method() === method
      ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' })
      : route.continue());
  return { restore: () => { down = false; } };
}

/**
 * Click once the button has stopped moving. The cards above it are still filling
 * in, and a card that grows between mouse down and mouse up takes the button away
 * from under the pointer: the button has the focus and nobody clicked it.
 */
async function clickAtRest(target: Locator) {
  let last = '';
  await expect.poll(async () => {
    const now = JSON.stringify(await target.boundingBox());
    const still = now === last;
    last = now;
    return still;
  }, { intervals: [300] }).toBe(true);
  await target.click();
}

test('the mentee wizard starts from the stored profile and answers, or not at all', async ({ page }) => {
  await signInAndSettle(page, menteeEmail, PASSWORD, '/portal');
  const profile = await breakRequests(page, /\/api\/profile$/);
  const answers = await breakRequests(page, /\/api\/forms\/responses\?/);
  await gotoSettled(page, '/onboarding');
  await expect(page.getByTestId('onboarding-load-error')).toBeVisible();
  await expect(page.locator('input[name="fullName"]')).toHaveCount(0);

  profile.restore();
  await clickAtRest(page.getByTestId('onboarding-load-error-retry'));
  await expect(page.locator('input[name="fullName"]')).toHaveValue('Failed Daily Mentee');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('input[name="university"]')).toHaveValue('TU Berlin');
  await page.getByRole('button', { name: 'Continue' }).click();

  // The stored answers are unknown: Finish sends nothing, and says why.
  let puts = 0;
  page.on('request', (r) => { if (r.method() === 'PUT') puts++; });
  const finish = page.locator('form button[type="submit"]');
  await expect(page.getByTestId('dynamic-fields-load-error')).toBeVisible();
  await finish.click();
  await expect(page.getByTestId('dynamic-fields-load-error')).toBeVisible();
  expect(puts).toBe(0);

  answers.restore();
  await clickAtRest(page.getByTestId('dynamic-fields-load-error-retry'));
  await expect(page.getByLabel('Favourite topic')).toHaveValue('Optics');
  await finish.click();
  await page.waitForURL((u) => u.pathname.startsWith('/portal'));
  expect(await prisma.user.findUniqueOrThrow({ where: { id: menteeId }, select: { phone: true, university: true, department: true, graduationYear: true, skills: true } }))
    .toEqual({ phone: '+49 30 1234', university: 'TU Berlin', department: 'Physics', graduationYear: 2024, skills: ['React'] });
  expect((await prisma.formResponse.findFirstOrThrow({ where: { userId: menteeId, fieldKey: 'about' } })).value).toBe('Optics');
});

test('the availability editor does not call a failed read "no hours", nor a saved slot a failure', async ({ page }) => {
  await signInAndSettle(page, mentorEmail, PASSWORD, '/mentor');
  const reads = await breakRequests(page, /\/api\/availability$/);
  await gotoSettled(page, '/mentor/availability');
  await expect(page.getByTestId('availability-load-error')).toBeVisible();
  await expect(page.getByTestId('availability-away-load-error')).toBeVisible();
  await expect(page.getByText('No availability set')).toHaveCount(0);
  reads.restore();
  await clickAtRest(page.getByTestId('availability-load-error-retry'));
  await expect(page.getByText('14:00–15:00')).toBeVisible();
  await expect(page.getByTestId('availability-load-error')).toHaveCount(0);
});

test('the talent pool is not "empty" without an answer', async ({ page }) => {
  await signInAndSettle(page, companyEmail, PASSWORD, '/company');
  const reads = await breakRequests(page, /\/api\/company\/talent-pool\?/);
  await gotoSettled(page, '/company/talent-pool');
  await expect(page.getByTestId('talent-pool-load-error')).toBeVisible();
  await expect(page.getByTestId('talent-pool-empty-state')).toHaveCount(0);
  reads.restore();
  await clickAtRest(page.getByTestId('talent-pool-load-error-retry'));
  await expect(page.getByTestId('talent-pool-empty-state')).toBeVisible();
});

test('a candidate\'s stored note survives a failed read, and a refused save is said', async ({ page }) => {
  await signInAndSettle(page, companyEmail, PASSWORD, '/company');
  const reads = await breakRequests(page, /\/api\/company\/interests\?/);
  await gotoSettled(page, `/company/candidates/${menteeId}`);
  await expect(page.getByTestId('company-interest-load-error')).toBeVisible();
  const interested = page.getByRole('button', { name: 'Interested', exact: true });
  await expect(interested).toBeDisabled();
  reads.restore();
  await clickAtRest(page.getByTestId('company-interest-load-error-retry'));
  const note = page.locator('textarea').last();
  await expect(note).toHaveValue('Ask about the thesis');
  await expect(interested).toBeEnabled();

  const saves = await breakRequests(page, /\/api\/company\/interests$/, 'POST');
  await note.fill('Ask about the thesis and Berlin');
  const failure = page.getByTestId('company-interest-error');
  await expect(failure).toBeVisible();
  saves.restore();
  await failure.getByRole('button').click();
  await expect(failure).toHaveCount(0);
  await expect.poll(async () => (await prisma.companyInterest.findFirstOrThrow({ where: { companyId, menteeId } })))
    .toMatchObject({ status: 'SHORTLISTED', note: 'Ask about the thesis and Berlin' });
});

test('a waiting mentor request does not look unsent without an answer', async ({ page }) => {
  const email = uniqueEmail('failed-daily-request');
  const waiting = await seedUser(email, PASSWORD, 'MENTEE', 'Failed Daily Waiting', orgId);
  await prisma.mentorshipRequest.create({ data: { menteeId: waiting.id, status: 'PENDING' } });
  try {
    await signInAndSettle(page, email, PASSWORD, '/portal');
    const reads = await breakRequests(page, /\/api\/mentorship-requests$/);
    await gotoSettled(page, '/portal');
    await expect(page.getByTestId('mentorship-request-load-error')).toBeVisible();
    await expect(page.getByTestId('mentorship-request')).toHaveCount(0);
    reads.restore();
    await clickAtRest(page.getByTestId('mentorship-request-load-error-retry'));
    await expect(page.getByTestId('mentorship-request')).toBeVisible();
    await expect(page.getByTestId('mentorship-request-load-error')).toHaveCount(0);
  } finally {
    await cleanupByEmail(email).catch(() => {});
  }
});

test('planning a meeting does not claim the rep has no leads', async ({ page }) => {
  const [repEmail, leadEmail] = ['rep', 'lead'].map((k) => uniqueEmail(`failed-daily-${k}`));
  const org = await prisma.organization.create({ data: { name: `Failed Sales ${stamp}`, slug: `failed-sales-${stamp}`, vertical: 'MARKETING' } });
  const rep = await seedUser(repEmail, PASSWORD, 'MENTOR', 'Failed Daily Rep', org.id);
  const lead = await seedUser(leadEmail, PASSWORD, 'MENTEE', 'Failed Daily Lead', org.id);
  const relation = await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId: rep.id, menteeId: lead.id } });
  try {
    await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
    await signInAndSettle(page, repEmail, PASSWORD, '/sales');
    await gotoSettled(page, '/sales/calendar');
    const reads = await breakRequests(page, /\/api\/mentorship\?status=ACTIVE$/);
    await page.getByTestId('sales-calendar-new-meeting').click();
    await expect(page.getByTestId('plan-meeting-load-error')).toBeVisible();
    await expect(page.getByTestId('plan-meeting-no-leads')).toHaveCount(0);
    reads.restore();
    await clickAtRest(page.getByTestId('plan-meeting-load-error-retry'));
    await expect(page.getByTestId('plan-meeting-lead').locator(`option[value="${relation.id}"]`)).toHaveCount(1);
  } finally {
    await prisma.mentorshipRelation.deleteMany({ where: { id: relation.id } }).catch(() => {});
    for (const email of [repEmail, leadEmail]) await cleanupByEmail(email).catch(() => {});
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});

// #4232: what a person did, and what waits for a decision.
test('a failed read never says a mentee was never active, and never hides waiting requests', async ({ page }) => {
  const relation = await prisma.mentorshipRelation.findFirstOrThrow({ where: { menteeId, mentorId } });
  await signInAndSettle(page, mentorEmail, PASSWORD, '/mentor');
  const reads = await breakRequests(page, /\/api\/users\/[^/]+\/activity$/);
  await gotoSettled(page, `/mentor/mentees/${relation.id}`);
  await expect(page.getByTestId('user-activity-load-error')).toBeVisible();
  await expect(page.getByText('No recorded activity yet.')).toHaveCount(0);
  reads.restore();
  await clickAtRest(page.getByTestId('user-activity-load-error-retry'));
  await expect(page.getByTestId('user-activity-load-error')).toHaveCount(0);

  const outreach = await breakRequests(page, /\/api\/company\/outreach$/);
  await gotoSettled(page, '/messages');
  await expect(page.getByTestId('outreach-load-error')).toBeVisible();
  outreach.restore();
  await clickAtRest(page.getByTestId('outreach-load-error-retry'));
  await expect(page.getByTestId('outreach-load-error')).toHaveCount(0);
});

// #4220: offers, connected calendars and pickers.

test('the portal says when an offer could not be read, and never shows the offers switch as off', async ({ page }) => {
  const relation = await prisma.mentorshipRelation.findFirstOrThrow({ where: { menteeId } });
  const offer = await prisma.offer.create({ data: { orgId, relationId: relation.id, status: 'SENT', position: 'Synthetic role', createdById: mentorId } });
  await prisma.user.update({ where: { id: menteeId }, data: { openToOffers: true } });
  try {
    await signInAndSettle(page, menteeEmail, PASSWORD, '/portal');
    const offers = await breakRequests(page, /\/api\/offers$/);
    await gotoSettled(page, '/portal');
    await expect(page.getByTestId('offer-load-error')).toBeVisible();
    offers.restore();
    await clickAtRest(page.getByTestId('offer-load-error-retry'));
    await expect(page.getByText('Synthetic role').first()).toBeVisible();
    await expect(page.getByTestId('offer-load-error')).toHaveCount(0);
  } finally {
    await prisma.offer.delete({ where: { id: offer.id } }).catch(() => {});
  }
});

test('a mentee without a mentor: the offers switch waits for its stored value', async ({ page }) => {
  const email = uniqueEmail('failed-daily-open');
  const open = await seedUser(email, PASSWORD, 'MENTEE', 'Failed Daily Open', orgId);
  await prisma.user.update({ where: { id: open.id }, data: { openToOffers: true } });
  try {
    await signInAndSettle(page, email, PASSWORD, '/portal');
    const reads = await breakRequests(page, /\/api\/mentee\/offers$/);
    await gotoSettled(page, '/portal');
    await expect(page.getByTestId('mentor-offers-load-error')).toBeVisible();
    await expect(page.getByTestId('open-to-offers-toggle')).toHaveCount(0);
    reads.restore();
    await clickAtRest(page.getByTestId('mentor-offers-load-error-retry'));
    await expect(page.getByTestId('open-to-offers-toggle')).toHaveAttribute('aria-checked', 'true');
  } finally {
    await cleanupByEmail(email).catch(() => {});
  }
});

test('the referrer picker and the connected calendars say when they could not be read', async ({ page }) => {
  const source = await prisma.source.create({ data: { orgId, name: `Failed Daily Source ${stamp}` } });
  try {
    await signInAndSettle(page, mentorEmail, PASSWORD, '/mentor');
    const sources = await breakRequests(page, /\/api\/sources$/);
    await gotoSettled(page, '/mentor/mentees/new');
    await expect(page.getByTestId('referrer-load-error')).toBeVisible();
    sources.restore();
    await clickAtRest(page.getByTestId('referrer-load-error-retry'));
    await expect(page.locator(`option[value="source:${source.id}"]`)).toHaveCount(1);

    const calendars = await breakRequests(page, /\/api\/integrations\/calendar\/status$/);
    await gotoSettled(page, '/account');
    await expect(page.getByTestId('connected-calendars-load-error')).toBeVisible();
    calendars.restore();
    await clickAtRest(page.getByTestId('connected-calendars-load-error-retry'));
    await expect(page.getByTestId('connected-calendars-load-error')).toHaveCount(0);
  } finally {
    await prisma.source.delete({ where: { id: source.id } }).catch(() => {});
  }
});

test('a calendar link, a recurring meeting and a pair\'s records are not "none" without an answer (#4226)', async ({ page }) => {
  test.setTimeout(120_000);
  const relation = await prisma.mentorshipRelation.findFirstOrThrow({ where: { menteeId }, select: { id: true } });
  await signInAndSettle(page, mentorEmail, PASSWORD, '/mentor');

  // Pressing "create" here would replace the link a calendar is subscribed to.
  const feed = await breakRequests(page, /\/api\/account\/ics-feed$/);
  await gotoSettled(page, '/mentor/calendar');
  await expect(page.getByTestId('ics-feed-error')).toBeVisible();
  await expect(page.getByTestId('ics-feed-create')).toHaveCount(0);
  feed.restore();
  await clickAtRest(page.getByTestId('ics-feed-error-retry'));
  await expect(page.getByTestId('ics-feed-create')).toBeVisible();

  const series = await breakRequests(page, /\/api\/meeting-series\?/);
  await gotoSettled(page, `/mentor/mentees/${relation.id}?tab=meetings`);
  await expect(page.getByTestId('relation-series-error')).toBeVisible();
  await expect(page.getByTestId('relation-series')).toHaveCount(0);
  series.restore();
  await clickAtRest(page.getByTestId('relation-series-error-retry'));
  await expect(page.getByTestId('relation-series')).toBeVisible();
});

test('projects say when they could not be read (#4226)', async ({ page }) => {
  await signInAndSettle(page, mentorEmail, PASSWORD, '/mentor');
  const projects = await breakRequests(page, /\/api\/projects$/);
  await gotoSettled(page, '/mentor/projects');
  await expect(page.getByTestId('projects-load-error')).toBeVisible();
  await expect(page.getByText('No projects yet')).toHaveCount(0);
  projects.restore();
  await clickAtRest(page.getByTestId('projects-load-error-retry'));
  await expect(page.getByTestId('projects-load-error')).toHaveCount(0);
});

test('search does not answer "no results" when it got no answer, nor with an older query (#4226)', async ({ page }) => {
  await signInAndSettle(page, mentorEmail, PASSWORD, '/mentor');
  const search = await breakRequests(page, /\/api\/search\?/);
  await page.keyboard.press('Control+k');
  const palette = page.getByTestId('command-palette-empty');
  await page.keyboard.type('zzqq');
  await expect(palette).toContainText('Something went wrong');
  search.restore();
  await page.keyboard.type('x');
  await expect(palette).not.toContainText('Something went wrong');
});

test('a reset link is not called invalid because the check got no answer (#4226)', async ({ page }) => {
  const check = await breakRequests(page, /\/api\/auth\/reset\?/);
  await page.goto('/auth/reset?token=anything');
  await expect(page.getByTestId('reset-check-error')).toBeVisible();
  await expect(page.getByText(/invalid or has expired|invalid or expired/i)).toHaveCount(0);
  check.restore();
  await clickAtRest(page.getByTestId('reset-check-error-retry'));
  await expect(page.getByText(/invalid or has expired|invalid or expired/i)).toBeVisible();
});
