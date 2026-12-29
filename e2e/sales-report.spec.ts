import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, gotoSettled, asHost, MARKETING_HOST } from './helpers/auth';
import { defaultTemplateForVertical, templateStagePayload } from '../src/lib/programTemplates';
import { outcomeStageKeysFrom, startStageKey } from '../src/lib/pipeline';
import { salesReportRange } from '../src/lib/salesOutcomeRule';

// The sales report /sales/reports (#4273, MARKETING only):
//   1. an admin reads won, lost, win rate, days, reasons and conversion, and
//      every figure leads to its records;
//   2. a rep reads the team's figures but not a colleague's reasons, in the page
//      and in the CSV; with the team read off, only their own;
//   3. another org's deals never count; INTERNSHIP has no such page.

test.describe.configure({ mode: 'serial' });

const PASSWORD = 'SalesReport123!';
const STAMP = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const email = (who: string) => uniqueEmail(`sreport-${who}-${STAMP}`);
const E = { admin: email('admin'), rep1: email('rep1'), rep2: email('rep2'), foreign: email('foreign'), intern: email('intern') };
const DAY = 24 * 60 * 60 * 1000;
const emails: string[] = Object.values(E);
const orgIds: string[] = [];
const ids: Record<string, string> = {};
const K = { FIRST: '', TRIAL: '', WON: '', LOST: '' };

async function seedOrg(label: string) {
  const org = await prisma.organization.create({ data: { name: `SReport ${label} ${STAMP}`, slug: `sreport-${label}-${STAMP}`, vertical: 'MARKETING' } });
  orgIds.push(org.id);
  await prisma.pipelineStage.createMany({
    data: templateStagePayload(defaultTemplateForVertical('MARKETING')!).stages.map((s) => ({ ...s, orgId: org.id })),
  });
  return org.id;
}

async function deal(
  name: string,
  orgId: string,
  mentorId: string,
  startDate: Date,
  stage: string,
  moves: { from: string; to: string; at: Date; reason?: string }[] = [],
  extra: { previousRelationId?: string; status?: 'COMPLETED'; lifecycleState?: string; menteeId?: string } = {},
) {
  let menteeId = extra.menteeId;
  if (!menteeId) {
    const address = email(`lead${emails.length}`);
    emails.push(address);
    menteeId = (await seedUser(address, PASSWORD, 'MENTEE', `${name} ${STAMP}`, orgId)).id;
  }
  const rel = await prisma.mentorshipRelation.create({
    data: { orgId, mentorId, pipelineStatus: stage, startDate, ...extra, menteeId },
  });
  for (const m of moves) {
    await prisma.statusChange.create({ data: { relationId: rel.id, fromStatus: m.from, toStatus: m.to, createdAt: m.at, reasonCode: m.reason ?? null } });
  }
  ids[name] = rel.id;
  return { id: rel.id, menteeId };
}

test.beforeAll(async () => {
  const org = await seedOrg('a');
  const other = await seedOrg('b');
  ids.org = org;
  const stages = await prisma.pipelineStage.findMany({ where: { orgId: org } });
  const outcome = outcomeStageKeysFrom(stages);
  Object.assign(K, { WON: outcome.finished[0], LOST: outcome.offPath[0], FIRST: startStageKey(stages) });
  K.TRIAL = stages.filter((s) => !s.isOffPath && !outcome.finished.includes(s.key)).sort((a, b) => b.order - a.order)[0].key;
  ids.admin = (await seedUser(E.admin, PASSWORD, 'ADMIN', `SReport Admin ${STAMP}`, org)).id;
  ids.rep1 = (await seedUser(E.rep1, PASSWORD, 'MENTOR', `Alpha Rep ${STAMP}`, org)).id;
  ids.rep2 = (await seedUser(E.rep2, PASSWORD, 'MENTOR', `Bravo Rep ${STAMP}`, org)).id;
  ids.foreign = (await seedUser(E.foreign, PASSWORD, 'MENTOR', `Foreign Rep ${STAMP}`, other)).id;
  ids.intern = (await seedUser(E.intern, PASSWORD, 'MENTOR', `Intern Mentor ${STAMP}`, null)).id;

  // Last quarter: a closed window, so no clock decides a number here.
  const start = salesReportRange('lastQuarter').gte.getTime();
  const on = (day: number) => new Date(start + day * DAY + 12 * 60 * 60 * 1000);
  await deal('Open', org, ids.rep1, on(1), K.FIRST);
  await deal('Won', org, ids.rep1, on(1), K.WON, [{ from: K.FIRST, to: K.TRIAL, at: on(5) }, { from: K.TRIAL, to: K.WON, at: on(11) }]);
  await deal('LostMine', org, ids.rep1, on(2), K.LOST, [{ from: K.FIRST, to: K.LOST, at: on(9), reason: 'PRICE' }]);
  await deal('LostTheirs', org, ids.rep2, on(2), K.LOST, [{ from: K.TRIAL, to: K.LOST, at: on(9), reason: 'COMPETITOR' }]);
  // Won long before, cancelled in the quarter.
  await deal('Cancelled', org, ids.rep2, on(-300), K.LOST, [
    { from: K.TRIAL, to: K.WON, at: on(-200) },
    { from: K.WON, to: K.LOST, at: on(20), reason: 'CUSTOMER_CANCELLED' },
  ]);
  // Handed over from rep1 to rep2 and won there after 30 days: one deal.
  const first = await deal('HandedOver', org, ids.rep1, on(10), K.TRIAL, [{ from: K.FIRST, to: K.TRIAL, at: on(12) }], { status: 'COMPLETED', lifecycleState: 'ENDED_REASSIGNED' });
  await deal('HandedOverWon', org, ids.rep2, on(20), K.WON, [{ from: K.TRIAL, to: K.WON, at: on(40) }], { previousRelationId: first.id, menteeId: first.menteeId });
  // Another org.
  await deal('Foreign', other, ids.foreign, on(1), K.WON, [{ from: K.TRIAL, to: K.WON, at: on(3) }]);
});

test.afterAll(async () => {
  await prisma.mentorshipRelation.updateMany({ where: { orgId: { in: orgIds } }, data: { previousRelationId: null } });
  for (const e of emails) await cleanupByEmail(e);
  await prisma.setting.deleteMany({ where: { orgId: { in: orgIds } } }).catch(() => {});
  await prisma.pipelineStage.deleteMany({ where: { orgId: { in: orgIds } } }).catch(() => {});
  await prisma.organization.deleteMany({ where: { id: { in: orgIds } } }).catch(() => {});
  await prisma.$disconnect();
});

async function signIn(page: Page, who: string, landing: string) {
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, who, PASSWORD, landing);
}

const REPORT = '/sales/reports?period=lastQuarter';

test('an admin reads the figures and opens the records behind them', async ({ page }) => {
  test.slow();
  await signIn(page, E.admin, '/admin');
  await gotoSettled(page, '/sales/team');
  await page.getByTestId('sales-team-report-link').click();
  await page.waitForURL('**/sales/reports');
  await gotoSettled(page, REPORT);

  // Open, Won, LostMine, LostTheirs and the handed-over deal once.
  await expect(page.getByTestId('sales-report-new')).toContainText(/5\s*1 of them still open/);
  await expect(page.getByTestId('sales-report-won')).toContainText('2');
  await expect(page.getByTestId('sales-report-lost')).toContainText('3');
  await expect(page.getByTestId('sales-report-lost')).toContainText('1 of them were customers who cancelled');
  // 2 won, 2 lost sales.
  await expect(page.getByTestId('sales-report-win-rate')).toContainText('50%');
  // 10 and 30 days.
  await expect(page.getByTestId('sales-report-days')).toContainText('20 days');

  await expect(page.getByTestId(`sales-report-stage-${K.FIRST}`)).toContainText('5');
  await expect(page.getByTestId(`sales-report-stage-${K.WON}`)).toContainText('2');
  await expect(page.getByTestId('sales-report-reason-PRICE')).toContainText('33%');
  await expect(page.getByTestId(`sales-report-person-${ids.rep2}`)).toContainText('30 days');

  await page.getByTestId('sales-report-reason-PRICE').getByRole('link').click();
  await page.waitForURL('**reason=PRICE**');
  const rows = page.locator('[data-testid^="sales-report-row-"]');
  await expect(rows).toHaveCount(1);
  await expect(page.getByTestId(`sales-report-row-${ids.LostMine}`)).toContainText('Price');
  await page.getByTestId('sales-report-clear').click();
  await expect(rows).toHaveCount(5);

  const axe = await new AxeBuilder({ page }).include('[data-testid="sales-reports"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);

  // One person: the tiles follow.
  await page.getByTestId(`sales-report-person-${ids.rep2}`).getByRole('link').click();
  await expect(page.getByTestId('sales-report-owner')).toContainText('Bravo Rep');
  await expect(page.getByTestId('sales-report-won')).toContainText('1');
  await expect(rows).toHaveCount(3);

  // Another org's win is in none of it.
  await expect(page.getByText(`Foreign ${STAMP}`)).toHaveCount(0);
});

test('a rep reads the team without a colleague’s reasons, and only their own when the team is closed', async ({ page }) => {
  test.slow();
  await signIn(page, E.rep1, '/sales');
  await expect(page.getByTestId('sales-reports-card')).toHaveAttribute('href', '/sales/reports');

  await prisma.setting.create({ data: { orgId: ids.org, key: 'salesTeamBookForReps', value: 'true' } });
  // A colleague's owner id and a reason filter in the URL widen nothing.
  await gotoSettled(page, `${REPORT}&owner=${ids.rep2}&reason=COMPETITOR`);
  await expect(page.locator('[data-testid^="sales-report-row-"]')).toHaveCount(5);
  await expect(page.getByTestId('sales-report-people')).toHaveCount(0);
  await expect(page.getByTestId(`sales-report-row-${ids.LostMine}`)).toContainText('Price');
  await expect(page.getByTestId(`sales-report-row-${ids.LostTheirs}`)).not.toContainText('competitor');

  const csv = await (await page.request.get('/api/sales/reports?period=lastQuarter')).text();
  expect(csv.trim().split('\n')).toHaveLength(6);
  expect(csv).toContain('"Price"');
  expect(csv).not.toContain('competitor');
  expect(csv).not.toContain('@');

  await prisma.setting.updateMany({ where: { orgId: ids.org, key: 'salesTeamBookForReps' }, data: { value: 'false' } });
  await gotoSettled(page, REPORT);
  await expect(page.locator('[data-testid^="sales-report-row-"]')).toHaveCount(2);
  await expect(page.getByTestId('sales-report-team')).toHaveCount(0);
  const own = await (await page.request.get(`/api/sales/reports?period=lastQuarter&owner=${ids.rep2}`)).text();
  expect(own.trim().split('\n')).toHaveLength(3);
});

test('the internship product has no sales report', async ({ page }) => {
  await signInAndSettle(page, E.intern, PASSWORD, '/mentor');
  expect((await page.request.get('/api/sales/reports')).status()).toBe(403);
  await page.goto('/sales/reports');
  await expect(page.getByTestId('sales-reports')).toHaveCount(0);
});
