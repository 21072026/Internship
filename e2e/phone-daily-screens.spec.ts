import { test, expect, type Page } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { asHost, gotoSettled, MARKETING_HOST, signInAndSettle } from './helpers/auth';

// #4216: what makes a daily screen usable on a phone, measured on the screens.

test.use({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });

const PASSWORD = 'PhoneDaily123';
const stamp = Date.now();
const mentorEmail = uniqueEmail('phone-mentor');
const menteeEmail = uniqueEmail('phone-mentee');
const repEmail = uniqueEmail('phone-rep');
let orgId = '';
let salesOrgId = '';

test.beforeAll(async () => {
  orgId = (await prisma.organization.create({ data: { name: `Phone ${stamp}`, slug: `phone-${stamp}` } })).id;
  salesOrgId = (await prisma.organization.create({ data: { name: `Phone Sales ${stamp}`, slug: `phone-sales-${stamp}`, vertical: 'MARKETING' } })).id;
  const mentor = await seedUser(mentorEmail, PASSWORD, 'MENTOR', 'Phone Mentor', orgId);
  await prisma.user.update({ where: { id: mentor.id }, data: { skills: ['React', 'SQL'] } });
  const mentee = await seedUser(menteeEmail, PASSWORD, 'MENTEE', 'Phone Mentee', orgId);
  const relation = await prisma.mentorshipRelation.create({ data: { orgId, mentorId: mentor.id, menteeId: mentee.id } });
  // The interaction list shows its search only once there is something to search.
  await prisma.interactionLog.create({ data: { relationId: relation.id, date: new Date(), type: 'Meeting', notes: 'Synthetic note' } });
  await seedUser(repEmail, PASSWORD, 'MENTOR', 'Phone Rep', salesOrgId);
});

test.afterAll(async () => {
  for (const email of [mentorEmail, menteeEmail, repEmail]) await cleanupByEmail(email).catch(() => {});
  await prisma.organization.deleteMany({ where: { id: { in: [orgId, salesOrgId] } } }).catch(() => {});
  await prisma.$disconnect();
});

/** The visible text fields that would zoom an iPhone, and those without a name. */
const fieldProblems = (page: Page) =>
  page.evaluate(() => {
    const skip = ['checkbox', 'radio', 'range', 'file', 'hidden', 'color', 'submit', 'button'];
    return [...document.querySelectorAll<HTMLInputElement>('input, select, textarea')]
      .filter((el) => !skip.includes(el.type) && el.getClientRects().length > 0)
      .flatMap((el) => {
        const name = el.id || el.dataset.testid || el.placeholder || el.type;
        const problems: string[] = [];
        if (parseFloat(getComputedStyle(el).fontSize) < 16) problems.push(`${name}: under 16px`);
        if (!el.labels?.length && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby')) problems.push(`${name}: no label`);
        return problems;
      });
  });

test('a field never zooms the page and always has a name', async ({ page }) => {
  test.slow();
  await signInAndSettle(page, mentorEmail, PASSWORD, '/mentor');
  for (const path of ['/mentor/mentees', '/mentor/interactions', '/mentor/meetings', '/mentor/availability', '/mentor/email', '/todos', '/account']) {
    await gotoSettled(page, path);
    await expect(page.locator('main :is(input, select, textarea):visible').first(), path).toBeVisible();
    await expect.poll(() => fieldProblems(page), { message: path }).toEqual([]);
  }
});

test('the account page: the channel table fits and a skill can be removed with a finger', async ({ page }) => {
  await signInAndSettle(page, mentorEmail, PASSWORD, '/mentor');
  await gotoSettled(page, '/account');
  const table = page.getByTestId('channel-matrix');
  await expect(table).toBeVisible();
  const box = await table.evaluate((el) => ({ table: el.scrollWidth, room: el.parentElement!.clientWidth }));
  expect(box.table).toBeLessThanOrEqual(box.room);
  const remove = await page.getByRole('button', { name: /React$/ }).first().boundingBox();
  expect(Math.min(remove!.width, remove!.height)).toBeGreaterThanOrEqual(24);
});

test('the three dashboard numbers share one row', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, repEmail, PASSWORD, '/sales');
  await gotoSettled(page, '/sales');
  const tops = await Promise.all(['open', 'accounts', 'attention'].map(async (k) => (await page.getByTestId(`sales-stat-${k}`).boundingBox())!.y));
  expect(new Set(tops.map(Math.round)).size).toBe(1);
});
