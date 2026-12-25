import { test, expect, type Page } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, asHost, MARKETING_HOST } from './helpers/auth';
import { defaultTemplateForVertical, templateStagePayload } from '../src/lib/programTemplates';

// #4143: the sales shell has a search box, on a phone too, and it returns what
// the rep may open: names across the team, contact details only in their own book.
test.describe.configure({ mode: 'serial' });

const PASSWORD = 'SalesRep123!';
const STAMP = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const repEmail = uniqueEmail(`srch-rep-${STAMP}`);
const colleagueEmail = uniqueEmail(`srch-col-${STAMP}`);
const mineEmail = uniqueEmail(`srch-mine-${STAMP}`);
const theirsEmail = uniqueEmail(`srch-theirs-${STAMP}`);
const outsideEmail = uniqueEmail(`srch-outside-${STAMP}`);
const ids = { org: '', company: '', mine: '', theirs: '' };

test.beforeAll(async () => {
  const org = await prisma.organization.create({ data: { name: `Search ${STAMP}`, slug: `search-${STAMP}`, vertical: 'MARKETING' } });
  ids.org = org.id;
  await prisma.pipelineStage.createMany({
    data: templateStagePayload(defaultTemplateForVertical('MARKETING')!).stages.map((s) => ({ ...s, orgId: org.id })),
  });
  await prisma.setting.create({ data: { orgId: org.id, key: 'salesTeamBookForReps', value: 'true' } });
  const user = async (email: string, role: 'MENTOR' | 'MENTEE', name: string, orgId: string | null = org.id) => {
    const u = await seedUser(email, PASSWORD, role, name);
    if (orgId) await prisma.user.update({ where: { id: u.id }, data: { orgId } });
    return u.id;
  };
  const rep = await user(repEmail, 'MENTOR', `Search Rep ${STAMP}`);
  const colleague = await user(colleagueEmail, 'MENTOR', `Search Colleague ${STAMP}`);
  ids.company = (await prisma.company.create({ data: { orgId: org.id, name: `Zephyr Handel ${STAMP}` } })).id;
  const record = async (mentorId: string, menteeId: string, companyId?: string) =>
    (await prisma.mentorshipRelation.create({ data: { orgId: org.id, mentorId, menteeId, companyId, pipelineStatus: 'LEAD_NEW' } })).id;
  ids.mine = await record(rep, await user(mineEmail, 'MENTEE', `Quillon Mine ${STAMP}`), ids.company);
  ids.theirs = await record(colleague, await user(theirsEmail, 'MENTEE', `Quillon Theirs ${STAMP}`));
  // Same name, another tenant: must never show up.
  await user(outsideEmail, 'MENTEE', `Quillon Outside ${STAMP}`, null);
});

test.afterAll(async () => {
  for (const email of [mineEmail, theirsEmail, outsideEmail, repEmail, colleagueEmail]) await cleanupByEmail(email);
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
type Hits = { users: { href: string; email: string }[]; companies: { href: string }[] };
const search = async (page: Page, q: string): Promise<Hits> =>
  (await page.request.get(`/api/search?surface=sales&q=${encodeURIComponent(q)}`)).json();

test('names follow the team read, contact details stay inside the own book', async ({ page }) => {
  await signIn(page);
  const mine = `/sales/leads/${ids.mine}`;
  const theirs = `/sales/leads/${ids.theirs}`;
  const hrefs = (h: Hits) => h.users.map((u) => u.href).sort();

  const byName = await search(page, 'Quillon');
  expect(hrefs(byName)).toEqual([mine, theirs].sort());
  expect(byName.users.every((u) => u.email === '')).toBe(true);

  expect(hrefs(await search(page, mineEmail))).toEqual([mine]);
  expect((await search(page, theirsEmail)).users).toEqual([]);

  // Leaving the parameter out must not open the mentor search to a rep.
  const plain: Hits = await (await page.request.get(`/api/search?q=${encodeURIComponent(mineEmail)}`)).json();
  expect(hrefs(plain)).toEqual([mine]);

  const byAccount = await search(page, `Zephyr Handel ${STAMP}`);
  expect(hrefs(byAccount)).toEqual([mine]);
  expect(byAccount.companies.map((c) => c.href)).toEqual([`/sales/accounts/${ids.company}`]);

  // Without the team read a colleague's lead is not findable at all.
  await prisma.setting.updateMany({ where: { orgId: ids.org, key: 'salesTeamBookForReps' }, data: { value: 'false' } });
  try {
    await expect.poll(async () => hrefs(await search(page, 'Quillon')), { timeout: 70_000 }).toEqual([mine]);
  } finally {
    await prisma.setting.updateMany({ where: { orgId: ids.org, key: 'salesTeamBookForReps' }, data: { value: 'true' } });
  }
});

test('a rep opens a lead from the search box, on desktop and on a phone', async ({ page }) => {
  await signIn(page);
  const option = page.getByRole('option', { name: /Quillon Mine/ });
  // A value typed before hydration is dropped with it, so type until it answers.
  await expect(async () => {
    await page.getByTestId('global-search-input').fill('');
    await page.getByTestId('global-search-input').fill(`Quillon Mine ${STAMP}`);
    await expect(option).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 40_000 });
  await option.click();
  await page.waitForURL((u) => u.pathname === `/sales/leads/${ids.mine}`);

  await page.setViewportSize({ width: 320, height: 720 });
  await expect(page.getByTestId('mobile-search-input')).toHaveCount(0);
  await page.getByTestId('mobile-search-toggle').click();
  await expect(page.getByTestId('mobile-search-input')).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.getByTestId('mobile-search-input').fill('Zephyr');
  await page.getByTestId(`mobile-search-option-company-${ids.company}`).click();
  await page.waitForURL((u) => u.pathname === `/sales/accounts/${ids.company}`);
  await expect(page.getByTestId('mobile-search-input')).toHaveCount(0);
});
