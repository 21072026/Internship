import { test, expect, type Page } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a fresh mentee sees the first-run checklist on the dashboard', async ({ page }) => {
  const email = uniqueEmail('checklist');
  const mentee = await seedUser(email, 'CheckPass123', 'MENTEE', 'Checklist Mentee');

  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', 'CheckPass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/portal'), { timeout: 20_000 });

    await expect(page.getByRole('heading', { name: 'Get started' })).toBeVisible({ timeout: 10_000 });
    // Scope to the checklist card — the mentorship-request gate box (#591) also
    // renders an "Upload your CV" link on the same dashboard.
    const checklist = page.getByTestId('onboarding-checklist');
    await expect(checklist.getByText('Upload your CV')).toBeVisible();
    await expect(checklist.getByText('Make your profile public')).toBeVisible();

    // The list leads to the mentor request, and so do the pages that stay
    // empty without a mentor.
    await checklist.getByTestId('onboarding-step-requestMentor').click();
    await expect(page.getByTestId('mentorship-request')).toBeInViewport();
    await page.goto('/portal/requests');
    await page.getByTestId('empty-portal-requests').getByRole('link').click();
    await page.waitForURL((u) => u.pathname === '/portal' && u.hash === '#mentor-request');
    await page.goto('/portal/journey');
    await expect(page.getByTestId('no-mentor-request')).toHaveAttribute('href', '/portal#mentor-request');

    // A waiting request ticks the step off.
    await prisma.mentorshipRequest.create({ data: { menteeId: mentee.id } });
    const { steps } = (await (await page.request.get('/api/onboarding')).json()) as { steps: { key: string; done: boolean }[] };
    expect(steps.find((s) => s.key === 'requestMentor')?.done).toBe(true);
  } finally {
    await prisma.mentorshipRequest.deleteMany({ where: { menteeId: mentee.id } });
    await cleanupByEmail(email);
  }
});

test('a mentee with a mentor starts with hello, and does not read the mentor\'s tasks as their own', async ({ page }) => {
  const email = uniqueEmail('checklist-hello');
  const mentorEmail = uniqueEmail('checklist-hello-mentor');
  const mentee = await seedUser(email, 'CheckPass123', 'MENTEE', 'Hello Mentee');
  const mentor = await seedUser(mentorEmail, 'CheckPass123', 'MENTOR', 'Hello Mentor');
  const relation = await prisma.mentorshipRelation.create({ data: { mentorId: mentor.id, menteeId: mentee.id } });
  try {
    await signIn(page, email, 'CheckPass123', '/portal');
    const step = page.getByTestId('onboarding-checklist').getByTestId('onboarding-step-sayHello');
    await expect(step).toBeVisible();

    await page.goto('/portal/journey');
    await expect(page.getByTestId('journey-group-mentor').getByText('Say hello', { exact: false }).first()).toBeVisible();
    await expect(page.getByTestId('journey-group-now').getByRole('listitem')).toHaveCount(0);

    await page.goto('/portal');
    await step.click();
    await page.waitForURL(`**/messages/${relation.id}`);
    await prisma.message.create({ data: { relationId: relation.id, senderId: mentee.id, body: 'Hello!' } });
    const { steps } = (await (await page.request.get('/api/onboarding')).json()) as { steps: { key: string; done: boolean }[] };
    expect(steps[0]).toMatchObject({ key: 'sayHello', done: true });
  } finally {
    await prisma.message.deleteMany({ where: { relationId: relation.id } });
    await prisma.mentorshipRelation.deleteMany({ where: { id: relation.id } });
    await cleanupByEmail(email);
    await cleanupByEmail(mentorEmail);
  }
});

test('a fresh mentor sees the profile/availability checklist on the dashboard (#912)', async ({ page }) => {
  const email = uniqueEmail('checklist-mentor');
  await seedUser(email, 'CheckPass123', 'MENTOR', 'Checklist Mentor');

  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', 'CheckPass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/mentor'), { timeout: 20_000 });

    await expect(page.getByRole('heading', { name: 'Get started' })).toBeVisible({ timeout: 10_000 });
    const checklist = page.getByTestId('onboarding-checklist');
    await expect(checklist.getByTestId('onboarding-step-bio')).toBeVisible();
    await expect(checklist.getByTestId('onboarding-step-interestsOrSkills')).toBeVisible();
    await expect(checklist.getByTestId('onboarding-step-mentorCapacity')).toBeVisible();
    await expect(checklist.getByTestId('onboarding-step-availability')).toBeVisible();
  } finally {
    await cleanupByEmail(email);
  }
});

test('a completed step is folded away until it is asked for', async ({ page }) => {
  const email = uniqueEmail('checklist-folded');
  const mentor = await seedUser(email, 'CheckPass123', 'MENTOR', 'Folded Mentor');
  await prisma.user.update({ where: { id: mentor.id }, data: { bio: 'I love mentoring.' } });
  try {
    await signIn(page, email, 'CheckPass123', '/mentor');
    const checklist = page.getByTestId('onboarding-checklist');
    await expect(checklist.getByTestId('onboarding-step-availability')).toBeVisible({ timeout: 10_000 });
    await expect(checklist.getByTestId('onboarding-step-bio')).toHaveCount(0);
    await checklist.getByRole('button', { name: 'Show completed steps (1)' }).click();
    await expect(checklist.getByTestId('onboarding-step-bio')).toBeVisible();
    await checklist.getByRole('button', { name: 'Hide completed steps (1)' }).click();
    await expect(checklist.getByTestId('onboarding-step-bio')).toHaveCount(0);
  } finally {
    await cleanupByEmail(email);
  }
});

test('the mentor checklist hides once bio, skills, capacity and availability are all set (#912)', async ({ page }) => {
  const email = uniqueEmail('checklist-mentor-done');
  const mentor = await seedUser(email, 'CheckPass123', 'MENTOR', 'Done Mentor');
  await prisma.user.update({
    where: { id: mentor.id },
    data: { bio: 'I love mentoring.', skills: ['React'], mentorCapacity: 3 },
  });
  await prisma.availabilitySlot.create({
    data: { mentorId: mentor.id, weekday: 1, startTime: '09:00', endTime: '10:00' },
  });

  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', 'CheckPass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/mentor'), { timeout: 20_000 });

    await expect(page.getByTestId('onboarding-checklist')).toHaveCount(0);
  } finally {
    await prisma.availabilitySlot.deleteMany({ where: { mentorId: mentor.id } });
    await cleanupByEmail(email);
  }
});

// --- #2068: the expanded ADMIN launch list + server-side dismissal -----------

async function signIn(page: Page, email: string, password: string, landing: string) {
  await page.goto('/auth/signin');
  await page.fill('input[type="email"], input[name="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => u.pathname.startsWith(landing), { timeout: 20_000 });
}

test('a fresh admin sees the whole launch list, with a guide behind each step (#2068)', async ({ page }) => {
  const email = uniqueEmail('checklist-admin');
  await seedUser(email, 'CheckPass123', 'ADMIN', 'Checklist Admin');

  try {
    await signIn(page, email, 'CheckPass123', '/admin');
    const checklist = page.getByTestId('onboarding-checklist');
    await expect(checklist).toBeVisible({ timeout: 10_000 });
    // Other rows in this database may have completed steps already: those are
    // folded until asked for, and only the open ones are listed at first.
    const { steps } = (await (await page.request.get('/api/onboarding')).json()) as { steps: { key: string; done: boolean }[] };
    const done = steps.filter((s) => s.done);
    await expect(checklist.locator('[data-testid^="onboarding-step-"]')).toHaveCount(steps.length - done.length);
    const toggle = checklist.getByTestId('onboarding-toggle-done');
    await expect(toggle).toHaveCount(done.length ? 1 : 0);
    if (done.length) await toggle.click();
    for (const key of [
      'configurePipeline',
      'setStageSlas',
      'documentRequirements',
      'evaluationTemplate',
      'inviteMentors',
      'inviteMentees',
      'addCompany',
      'assignMentorship',
      'firstInteraction',
    ]) {
      await expect(checklist.getByTestId(`onboarding-step-${key}`)).toBeVisible();
    }
    // The guide stays collapsed until it is asked for.
    await expect(checklist.getByTestId('onboarding-guide-setStageSlas')).toHaveCount(0);
    await checklist.getByTestId('onboarding-guide-toggle-setStageSlas').click();
    await expect(checklist.getByTestId('onboarding-guide-setStageSlas')).toBeVisible();
  } finally {
    await cleanupByEmail(email);
  }
});

test('a dismissal survives a fresh browser and closes nobody else’s checklist (#2068)', async ({ browser }) => {
  const email = uniqueEmail('checklist-dismiss');
  const otherEmail = uniqueEmail('checklist-other');
  const dismisser = await seedUser(email, 'CheckPass123', 'ADMIN', 'Dismissing Admin');
  const other = await seedUser(otherEmail, 'CheckPass123', 'ADMIN', 'Other Admin');

  const first = await browser.newContext();
  const second = await browser.newContext();
  const third = await browser.newContext();
  try {
    const page = await first.newPage();
    await signIn(page, email, 'CheckPass123', '/admin');
    await expect(page.getByTestId('onboarding-checklist')).toBeVisible({ timeout: 10_000 });

    // A body naming somebody else is rejected outright: the handler takes the
    // user from the session and accepts no other field.
    const spoofed = await page.request.post('/api/onboarding/dismiss', {
      data: { userId: other.id, dismissed: true },
    });
    expect(spoofed.status()).toBe(400);

    await page.getByTestId('onboarding-checklist').getByRole('button', { name: 'Dismiss' }).click();
    await expect(page.getByTestId('onboarding-checklist')).toHaveCount(0);
    await expect
      .poll(() =>
        prisma.userGuidanceState.count({
          where: { userId: dismisser.id, dismissedAt: { not: null } },
        })
      )
      .toBe(1);

    // A different browser: empty localStorage, so only the server can know.
    const clean = await second.newPage();
    await signIn(clean, email, 'CheckPass123', '/admin');
    await expect(clean.getByTestId('onboarding-checklist')).toHaveCount(0);

    // The other admin is untouched — no row, and the card still shows.
    const otherPage = await third.newPage();
    await signIn(otherPage, otherEmail, 'CheckPass123', '/admin');
    await expect(otherPage.getByTestId('onboarding-checklist')).toBeVisible({ timeout: 10_000 });
    expect(await prisma.userGuidanceState.count({ where: { userId: other.id } })).toBe(0);
  } finally {
    await first.close();
    await second.close();
    await third.close();
    await cleanupByEmail(email);
    await cleanupByEmail(otherEmail);
  }
});

// The launch list counts THIS organisation's companies, mentorships and
// conversations — an admin of a brand-new tenant used to see those three steps
// already ticked by other tenants' rows. The default org always holds some
// in the suite's shared database; the new org holds none.
test('a new organisation’s launch list is not ticked off by another tenant’s rows', async ({ page }) => {
  const stamp = Date.now();
  const org = await prisma.organization.create({ data: { name: `Checklist Scope ${stamp}`, slug: `checklist-scope-${stamp}` } });
  const email = uniqueEmail('checklist-scope-admin');
  await seedUser(email, 'CheckPass123', 'ADMIN', 'Checklist Scope Admin', org.id);
  // Make sure another tenant really does have each of the three.
  const otherEmail = uniqueEmail('checklist-scope-other');
  const otherMentor = await seedUser(otherEmail, 'x', 'MENTOR', 'Other Tenant Mentor');
  const otherMenteeEmail = uniqueEmail('checklist-scope-other-mentee');
  const otherMentee = await seedUser(otherMenteeEmail, 'x', 'MENTEE', 'Other Tenant Mentee');
  const otherCompany = await prisma.company.create({ data: { name: `Other Tenant Co ${stamp}`, orgId: otherMentor.orgId } });
  const otherRelation = await prisma.mentorshipRelation.create({
    data: { mentorId: otherMentor.id, menteeId: otherMentee.id, orgId: otherMentor.orgId, status: 'ACTIVE' },
  });
  await prisma.interactionLog.create({ data: { relationId: otherRelation.id, type: 'Meeting', notes: 'other tenant', date: new Date() } });

  try {
    await signIn(page, email, 'CheckPass123', '/admin');
    const steps = (await (await page.request.get('/api/onboarding')).json()).steps as { key: string; done: boolean }[];
    const done = Object.fromEntries(steps.map((s) => [s.key, s.done]));
    expect(done.addCompany).toBe(false);
    expect(done.assignMentorship).toBe(false);
    expect(done.firstInteraction).toBe(false);
  } finally {
    await prisma.interactionLog.deleteMany({ where: { relationId: otherRelation.id } });
    await prisma.mentorshipRelation.deleteMany({ where: { id: otherRelation.id } });
    await prisma.company.deleteMany({ where: { id: otherCompany.id } });
    for (const e of [email, otherEmail, otherMenteeEmail]) await cleanupByEmail(e);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});

// A list brought in from a spreadsheet ticks "invite your first mentees" while
// nobody on it can sign in. The step appears only then, and follows the links.
test('imported people without access get their own launch step', async ({ page }) => {
  const stamp = Date.now();
  const org = await prisma.organization.create({ data: { name: `Checklist Access ${stamp}`, slug: `checklist-access-${stamp}` } });
  const email = uniqueEmail('checklist-access-admin');
  const personEmail = uniqueEmail('checklist-access-person');
  await seedUser(email, 'CheckPass123', 'ADMIN', 'Checklist Access Admin', org.id);
  const step = async () =>
    ((await (await page.request.get('/api/onboarding')).json()).steps as { key: string; done: boolean; href: string }[]).find((s) => s.key === 'giveAccess');
  try {
    await signIn(page, email, 'CheckPass123', '/admin');
    expect(await step()).toBeUndefined();

    const person = await prisma.user.create({
      data: { email: personEmail, password: '!imported-no-login', fullName: 'Imported Person', role: 'MENTEE', orgId: org.id },
    });
    expect(await step()).toMatchObject({ done: false, href: '/admin/candidates?noAccess=1' });

    await prisma.passwordResetToken.create({
      data: { userId: person.id, token: `checklist-access-${stamp}`, purpose: 'SET_INITIAL', expiresAt: new Date(Date.now() + 86_400_000) },
    });
    expect((await step())?.done).toBe(true);
  } finally {
    for (const e of [email, personEmail]) await cleanupByEmail(e);
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
  }
});
