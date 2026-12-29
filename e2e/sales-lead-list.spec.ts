import { test, expect, type Page } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, gotoSettled, asHost, MARKETING_HOST } from './helpers/auth';
import { contactSinceWhere, getLastContacts } from '../src/lib/lastContact';
import { defaultTemplateForVertical, templateStagePayload } from '../src/lib/programTemplates';

// #4153: the sales lead list. What the URL may ask for is unit-tested
// (scripts/test/sales-lead-list.test.mjs); here: the real rows, the tenant and
// what a colleague's row gives away.
test.describe.configure({ mode: 'serial' });

const PASSWORD = 'SalesRep123!';
const STAMP = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const repEmail = uniqueEmail(`list-rep-${STAMP}`);
const colleagueEmail = uniqueEmail(`list-col-${STAMP}`);
const leadEmails = ['late', 'later', 'none', 'won', 'theirs'].map((k) => uniqueEmail(`list-${k}-${STAMP}`));
const ids: Record<string, string> = {};
const DAY = 24 * 60 * 60 * 1000;

test.beforeAll(async () => {
  const org = await prisma.organization.create({ data: { name: `List ${STAMP}`, slug: `list-${STAMP}`, vertical: 'MARKETING' } });
  ids.org = org.id;
  await prisma.pipelineStage.createMany({
    data: templateStagePayload(defaultTemplateForVertical('MARKETING')!).stages.map((s) => ({ ...s, orgId: org.id })),
  });
  await prisma.setting.create({ data: { orgId: org.id, key: 'salesTeamBookForReps', value: 'true' } });
  const user = async (email: string, role: 'MENTOR' | 'MENTEE', name: string) => {
    const u = await seedUser(email, PASSWORD, role, name);
    await prisma.user.update({ where: { id: u.id }, data: { orgId: org.id } });
    return u.id;
  };
  const rep = await user(repEmail, 'MENTOR', `List Rep ${STAMP}`);
  const colleague = await user(colleagueEmail, 'MENTOR', `List Colleague ${STAMP}`);
  ids.company = (await prisma.company.create({ data: { orgId: org.id, name: `Orbit Handel ${STAMP}` } })).id;
  const record = async (n: number, mentorId: string, name: string, pipelineStatus: string, days: number | null, valueMinor?: number, companyId?: string) =>
    (
      await prisma.mentorshipRelation.create({
        data: {
          orgId: org.id,
          mentorId,
          menteeId: await user(leadEmails[n], 'MENTEE', name),
          pipelineStatus,
          companyId,
          nextActionAt: days === null ? null : new Date(Date.now() + days * DAY),
          ...(valueMinor ? { value: { create: { orgId: org.id, valueMinor } } } : {}),
        },
      })
    ).id;
  ids.late = await record(0, rep, `Alpha Late ${STAMP}`, 'LEAD_CONTACTED', -3, 10_000);
  ids.later = await record(1, rep, `Beta Later ${STAMP}`, 'LEAD_NEW', 5, 90_000, ids.company);
  ids.none = await record(2, rep, `Gamma None ${STAMP}`, 'LEAD_NEW', null);
  ids.won = await record(3, rep, `Delta Won ${STAMP}`, 'DEAL_WON', null);
  ids.theirs = await record(4, colleague, `Epsilon Theirs ${STAMP}`, 'LEAD_NEW', -2, 77_700);
});

test.afterAll(async () => {
  for (const email of [...leadEmails, repEmail, colleagueEmail]) await cleanupByEmail(email);
  await prisma.company.deleteMany({ where: { orgId: ids.org } }).catch(() => {});
  await prisma.setting.deleteMany({ where: { orgId: ids.org } }).catch(() => {});
  await prisma.pipelineStage.deleteMany({ where: { orgId: ids.org } }).catch(() => {});
  await prisma.organization.deleteMany({ where: { id: ids.org } }).catch(() => {});
  await prisma.$disconnect();
});

async function signIn(page: Page) {
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, repEmail, PASSWORD, '/sales');
}
/** The rows on screen, by their fixture name, in order. */
async function rows(page: Page): Promise<string[]> {
  await expect(page.getByTestId('sales-leads')).toBeVisible();
  const testIds = await page.locator('[data-testid^="sales-leads-row-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!.replace('sales-leads-row-', '')));
  return testIds.map((id) => Object.keys(ids).find((k) => ids[k] === id) ?? id);
}

test('views, sorting and search on the own book', async ({ page }) => {
  await signIn(page);
  await gotoSettled(page, '/sales/leads?sort=next');
  // Dated rows first, the one without a next step last; the won deal is not open.
  expect(await rows(page)).toEqual(['late', 'later', 'none']);
  await expect(page.getByTestId(`sales-leads-row-${ids.late}`)).toContainText('Overdue');

  await gotoSettled(page, '/sales/leads?sort=value&dir=desc');
  expect(await rows(page)).toEqual(['later', 'late', 'none']);

  await page.getByTestId('sales-leads-view-overdue').click();
  await page.waitForURL(/view=overdue/);
  await expect(page.locator('[data-testid^="sales-leads-row-"]')).toHaveCount(1);
  expect(await rows(page)).toEqual(['late']);
  // The count is spoken: the list changed without moving focus.
  await expect(page.getByTestId('live-region-polite')).toHaveText('1 result shown');

  await gotoSettled(page, '/sales/leads?view=noNextStep');
  expect(await rows(page)).toEqual(['none']);
  await gotoSettled(page, '/sales/leads?view=closed');
  expect(await rows(page)).toEqual(['won']);

  await gotoSettled(page, '/sales/leads');
  await page.getByTestId('sales-leads-search').fill('orbit');
  await page.getByTestId('sales-leads-apply').click();
  await page.waitForURL(/q=orbit/);
  await expect(page.locator('[data-testid^="sales-leads-row-"]')).toHaveCount(1);
  expect(await rows(page)).toEqual(['later']);
});

test('a saved view opens the list as it was saved', async ({ page }) => {
  await signIn(page);
  // Two words, one from the account and one from the person.
  await gotoSettled(page, '/sales/leads?view=all&sort=name&q=beta+orbit');
  expect(await rows(page)).toEqual(['later']);
  await page.getByTestId('saved-views-save').click();
  await page.getByTestId('saved-views-name').fill('Orbit');
  await expect(page.getByTestId('saved-views-share')).toHaveCount(0);
  await page.getByTestId('saved-views-confirm').click();
  await expect(page.getByRole('button', { name: 'Orbit', exact: true })).toBeVisible();

  await gotoSettled(page, '/sales/leads');
  await page.getByRole('button', { name: 'Orbit', exact: true }).click();
  await page.waitForURL(/view=all/);
  await expect(page).toHaveURL(/q=beta/);
  await expect(page.locator('[data-testid^="sales-leads-row-"]')).toHaveCount(1);
  expect(await rows(page)).toEqual(['later']);
});

test("the team list names a colleague's lead, not their follow-up or value", async ({ page }) => {
  await signIn(page);
  await gotoSettled(page, '/sales/leads?scope=team&sort=name');
  expect(await rows(page)).toEqual(['late', 'later', 'theirs', 'none']);
  const theirs = page.getByTestId(`sales-leads-row-${ids.theirs}`);
  await expect(theirs).toContainText(`List Colleague ${STAMP}`);
  await expect(theirs).not.toContainText('Overdue');
  await expect(theirs).not.toContainText('777');
  await expect(page.getByTestId('sales-leads-view-overdue')).toHaveCount(0);
  // Asked for in the URL anyway: the plain open list, not a filter that gives it away.
  await gotoSettled(page, '/sales/leads?scope=team&view=overdue&sort=name');
  expect(await rows(page)).toEqual(['late', 'later', 'theirs', 'none']);

  await prisma.setting.updateMany({ where: { orgId: ids.org, key: 'salesTeamBookForReps' }, data: { value: 'false' } });
  try {
    await expect(async () => {
      await gotoSettled(page, '/sales/leads?scope=team&sort=name');
      expect(await rows(page)).toEqual(['late', 'later', 'none']);
    }).toPass({ timeout: 70_000 });
  } finally {
    await prisma.setting.updateMany({ where: { orgId: ids.org, key: 'salesTeamBookForReps' }, data: { value: 'true' } });
  }
});

test('leads without contact for 14 days: the list and the shared rule agree (#4273)', async ({ page }) => {
  const old = new Date(Date.now() - 40 * DAY);
  const mine = [ids.late, ids.later, ids.none];
  await prisma.mentorshipRelation.updateMany({ where: { id: { in: mine } }, data: { startDate: old } });
  const log = (relationId: string, days: number, outcome: 'REACHED' | 'NOT_REACHED' = 'REACHED') =>
    prisma.interactionLog.create({ data: { relationId, date: new Date(Date.now() - days * DAY), type: 'Call', notes: 'x', outcome } });
  await log(ids.late, 20);
  await log(ids.late, 2, 'NOT_REACHED'); // nobody answered: no contact
  await log(ids.later, 2);
  await signIn(page);
  await gotoSettled(page, '/sales/leads?view=quiet&sort=name');
  expect(await rows(page)).toEqual(['late', 'none']);
  await expect(page.getByTestId(`sales-leads-contact-${ids.none}`)).toHaveText('Not yet');

  const relations = await prisma.mentorshipRelation.findMany({ where: { id: { in: mine } }, select: { id: true, menteeId: true } });
  const since = new Date(Date.now() - 14 * DAY);
  const contacts = await getLastContacts(relations);
  const spoken = await prisma.mentorshipRelation.findMany({ where: { id: { in: mine }, ...(await contactSinceWhere(since)) }, select: { id: true } });
  expect(spoken.map((r) => r.id).sort()).toEqual(mine.filter((id) => (contacts.get(id)?.at ?? old) >= since).sort());
});

test("a colleague's lead is found by name, never by its e-mail; the owner filter narrows the team list", async ({ page }) => {
  await signIn(page);
  await gotoSettled(page, `/sales/leads?scope=team&q=${encodeURIComponent(leadEmails[4])}`);
  await expect(page.getByTestId('sales-leads-empty')).toBeVisible();
  await gotoSettled(page, `/sales/leads?q=${encodeURIComponent(leadEmails[1])}`);
  expect(await rows(page)).toEqual(['later']);
  await gotoSettled(page, '/sales/leads?scope=team');
  await page.getByTestId('sales-leads-owner').selectOption({ label: `List Colleague ${STAMP}` });
  await page.getByTestId('sales-leads-apply').click();
  await page.waitForURL(/owner=/);
  await expect(page.locator('[data-testid^="sales-leads-row-"]')).toHaveCount(1);
  expect(await rows(page)).toEqual(['theirs']);
});

test('the list fits a 320 px phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await signIn(page);
  await gotoSettled(page, '/sales/leads');
  await expect(page.getByTestId('sales-leads-table')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test('a lead opened from the list steps through it and goes back to the same filters (#4273)', async ({ page }) => {
  await signIn(page);
  const list = '/sales/leads?q=a&sort=name';
  await gotoSettled(page, list);
  const order = await rows(page);
  expect(order.length).toBeGreaterThan(2);
  await page.getByTestId(`sales-leads-row-${ids[order[0]]}`).getByRole('link').first().click();
  await page.waitForURL(new RegExp(`/sales/leads/${ids[order[0]]}`));
  const trail = page.getByTestId('sales-lead-trail');
  await expect(trail).toContainText(`1 of ${order.length}`);
  await expect(page.getByTestId('sales-lead-previous')).toHaveCount(0);
  await page.getByTestId('sales-lead-next').click();
  await page.waitForURL(new RegExp(`/sales/leads/${ids[order[1]]}`));
  await expect(trail).toContainText(`2 of ${order.length}`);
  await page.getByTestId('sales-lead-back').click();
  await page.waitForURL(/\/sales\/leads\?/);
  expect(await rows(page)).toEqual(order);

  // A tab that never showed the list keeps the plain way back.
  await page.evaluate(() => sessionStorage.removeItem('sales-lead-trail'));
  await gotoSettled(page, `/sales/leads/${ids.late}`);
  await expect(page.getByTestId('sales-lead-back')).toHaveAttribute('href', '/sales');
  await expect(trail).toHaveCount(0);
});
