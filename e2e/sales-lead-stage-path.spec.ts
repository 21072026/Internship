import { test, expect, type Page } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, gotoSettled, asHost, MARKETING_HOST } from './helpers/auth';
import { defaultTemplateForVertical, templateStagePayload } from '../src/lib/programTemplates';

// #4139: a rep moves a lead along the funnel from the lead's own page — on a
// phone it is the only way — and the sales dashboard counts only open leads.
test.describe.configure({ mode: 'serial' });

const PASSWORD = 'SalesRep123!';
const STAMP = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const repEmail = uniqueEmail(`stagepath-rep-${STAMP}`);
const colleagueEmail = uniqueEmail(`stagepath-col-${STAMP}`);
const leadEmails = ['open', 'won', 'theirs'].map((k) => uniqueEmail(`stagepath-${k}-${STAMP}`));
const ids = { org: '', company: '', open: '', won: '', theirs: '' };

test.beforeAll(async () => {
  const org = await prisma.organization.create({
    data: { name: `StagePath ${STAMP}`, slug: `stagepath-${STAMP}`, vertical: 'MARKETING' },
  });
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
  const rep = await user(repEmail, 'MENTOR', `Stage Rep ${STAMP}`);
  const colleague = await user(colleagueEmail, 'MENTOR', `Stage Colleague ${STAMP}`);
  ids.company = (await prisma.company.create({ data: { orgId: org.id, name: `Kepler Handel ${STAMP}` } })).id;
  const record = async (n: number, mentorId: string, name: string, pipelineStatus: string) =>
    (
      await prisma.mentorshipRelation.create({
        data: { orgId: org.id, mentorId, menteeId: await user(leadEmails[n], 'MENTEE', name), companyId: ids.company, pipelineStatus },
      })
    ).id;
  ids.open = await record(0, rep, `Open Lead ${STAMP}`, 'LEAD_CONTACTED');
  ids.won = await record(1, rep, `Won Lead ${STAMP}`, 'DEAL_WON');
  ids.theirs = await record(2, colleague, `Their Lead ${STAMP}`, 'LEAD_NEW');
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
const stageOf = async (id: string) => (await prisma.mentorshipRelation.findUnique({ where: { id } }))?.pipelineStatus;

test('the dashboard counts open leads only; the account is on the card and searchable', async ({ page }) => {
  await signIn(page);
  await expect(page.getByTestId('sales-stat-open')).toContainText('1');
  const names = page.getByTestId('sales-records').locator('tbody tr');
  await expect(names).toHaveCount(2);
  await expect(names.last()).toContainText(`Won Lead ${STAMP}`);

  await gotoSettled(page, '/sales/board');
  const cards = page.getByTestId('board-card');
  await expect(cards).toHaveCount(2, { timeout: 20_000 });
  await expect(cards.first().getByTestId('board-card-company')).toHaveText(`Kepler Handel ${STAMP}`);
  await page.getByTestId('mentor-board-search').fill('kepler');
  await expect(cards).toHaveCount(2);
  await page.getByTestId('mentor-board-search').fill('no such account');
  await expect(cards).toHaveCount(0);
});

test('the lead page moves the stage, undoes it, and asks why before a lost deal', async ({ page }) => {
  await signIn(page);
  await gotoSettled(page, `/sales/leads/${ids.open}`);
  await page.getByTestId('lead-stage-LEAD_QUALIFIED').click();
  await expect.poll(() => stageOf(ids.open)).toBe('LEAD_QUALIFIED');
  await expect(page.getByTestId('sales-lead-stage')).toHaveText('Qualified');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => stageOf(ids.open)).toBe('LEAD_CONTACTED');
  await expect(page.getByTestId('sales-lead-stage')).toHaveText('Contacted');

  // Off path: the reason comes first, and cancelling writes nothing.
  await page.getByTestId('lead-stage-DEAL_LOST').click();
  await expect(page.getByTestId('dropoff-reason-dialog')).toBeVisible();
  await page.getByTestId('dropoff-reason-cancel').click();
  expect(await stageOf(ids.open)).toBe('LEAD_CONTACTED');
});

test('a lead somebody else moved in the meantime is not moved back (#4914)', async ({ page }) => {
  await signIn(page);
  await gotoSettled(page, `/sales/leads/${ids.open}`);
  await expect(page.getByTestId('sales-lead-stage')).toHaveText('Contacted');
  await prisma.mentorshipRelation.update({ where: { id: ids.open }, data: { pipelineStatus: 'LEAD_QUALIFIED' } });
  await page.getByTestId('lead-stage-LEAD_NEW').click();
  await expect(page.getByTestId('toast-stack')).toContainText('somebody changed this record in the meantime');
  await expect(page.getByTestId('sales-lead-stage')).toHaveText('Qualified');
  expect(await stageOf(ids.open)).toBe('LEAD_QUALIFIED');
  await prisma.mentorshipRelation.update({ where: { id: ids.open }, data: { pipelineStatus: 'LEAD_CONTACTED' } });
});

test("a colleague's lead shows its stage and offers no move", async ({ page }) => {
  await signIn(page);
  await gotoSettled(page, `/sales/leads/${ids.theirs}`);
  await expect(page.getByTestId('lead-stage-path')).toBeVisible();
  await expect(page.getByTestId('lead-stage-path').getByRole('button')).toHaveCount(0);
});

// "Testphase läuft" and "Testphase abgelaufen" both read "Testphas…" on a small laptop.
test('every stage is readable in full at 1024 px in German', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await signIn(page);
  await prisma.user.updateMany({ where: { email: repEmail }, data: { preferredLanguage: 'de' } });
  await page.context().addCookies([{ name: 'locale', value: 'de', url: baseURL! }]);
  try {
    await gotoSettled(page, `/sales/leads/${ids.open}`);
    const labels = page.getByTestId('lead-stage-path').locator('[data-testid^="lead-stage-"] > span');
    await expect(labels.filter({ hasText: 'Testphase abgelaufen' })).toBeVisible();
    // A wide font, as on a machine without the usual ones.
    await page.addStyleTag({ content: '[data-testid^="lead-stage-"] { letter-spacing: 1px }' });
    const cut = await labels.evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).map((e) => e.textContent));
    expect(cut).toEqual([]);
  } finally {
    await prisma.user.updateMany({ where: { email: repEmail }, data: { preferredLanguage: null } });
  }
});

test('on a phone the select moves it, and a lost lead is no longer moved from here', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await gotoSettled(page, `/sales/leads/${ids.open}`);
  const select = page.getByTestId('lead-stage-select');
  await select.selectOption('LEAD_QUALIFIED');
  await expect.poll(() => stageOf(ids.open)).toBe('LEAD_QUALIFIED');
  await expect(select).toHaveValue('LEAD_QUALIFIED');
  await expect(select).toBeEnabled();

  await select.selectOption('DEAL_LOST');
  const reason = page.getByTestId('dropoff-reason-select');
  await reason.selectOption({ index: 1 });
  await page.getByTestId('dropoff-reason-confirm').click();
  await expect.poll(() => stageOf(ids.open)).toBe('DEAL_LOST');
  await expect(select).toHaveValue('DEAL_LOST');
  await expect(select).toBeDisabled();
});
