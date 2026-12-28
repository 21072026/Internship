import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle, gotoSettled, asHost, MARKETING_HOST } from './helpers/auth';

// Who looks after an account (#4162, src/lib/accountOwner.ts): an admin or the
// sales dispatcher names one person; that person has the account in "My
// companies" and can open it without a record of their own there.

test.describe.configure({ mode: 'serial' });

const PASSWORD = 'AccountOwner123!';
const STAMP = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const E = {
  admin: uniqueEmail(`ao-admin-${STAMP}`),
  rep: uniqueEmail(`ao-rep-${STAMP}`),
  other: uniqueEmail(`ao-other-${STAMP}`),
  dispatcher: uniqueEmail(`ao-disp-${STAMP}`),
  lead: uniqueEmail(`ao-lead-${STAMP}`),
  foreign: uniqueEmail(`ao-foreign-${STAMP}`),
};
const ids: Record<string, string> = {};

test.beforeAll(async () => {
  for (const key of ['orgA', 'orgB']) {
    ids[key] = (await prisma.organization.create({ data: { name: `AO ${key} ${STAMP}`, slug: `ao-${key.toLowerCase()}-${STAMP}`, vertical: 'MARKETING' } })).id;
  }
  // The team read off: the account opens through ownership alone.
  await prisma.setting.create({ data: { orgId: ids.orgA, key: 'salesTeamBookForReps', value: 'false' } });
  ids.admin = (await seedUser(E.admin, PASSWORD, 'ADMIN', `AO Admin ${STAMP}`, ids.orgA)).id;
  ids.rep = (await seedUser(E.rep, PASSWORD, 'MENTOR', `AO Rep ${STAMP}`, ids.orgA)).id;
  ids.other = (await seedUser(E.other, PASSWORD, 'MENTOR', `AO Other ${STAMP}`, ids.orgA)).id;
  ids.dispatcher = (await seedUser(E.dispatcher, PASSWORD, 'MENTOR', `AO Dispatcher ${STAMP}`, ids.orgA)).id;
  await prisma.user.update({ where: { id: ids.dispatcher }, data: { salesDispatcher: true } });
  ids.lead = (await seedUser(E.lead, PASSWORD, 'MENTEE', `AO Lead ${STAMP}`, ids.orgA)).id;
  ids.foreign = (await seedUser(E.foreign, PASSWORD, 'MENTOR', `AO Foreign ${STAMP}`, ids.orgB)).id;
  ids.company = (await prisma.company.create({ data: { orgId: ids.orgA, name: `AO Quiet ${STAMP}` } })).id;
  ids.foreignCompany = (await prisma.company.create({ data: { orgId: ids.orgB, name: `AO Elsewhere ${STAMP}` } })).id;
});

test.afterAll(async () => {
  const orgId = { in: [ids.orgA, ids.orgB] };
  await prisma.company.deleteMany({ where: { orgId } }).catch(() => {});
  for (const email of Object.values(E)) await cleanupByEmail(email);
  await prisma.setting.deleteMany({ where: { orgId } }).catch(() => {});
  await prisma.organization.deleteMany({ where: { id: orgId } }).catch(() => {});
  await prisma.$disconnect();
});

test('an admin names the owner on the account page', async ({ page }) => {
  test.slow();
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, E.admin, PASSWORD, '/admin');
  await gotoSettled(page, `/admin/companies/${ids.company}`);
  await expect(page.getByTestId('company-detail-owner')).toContainText('Nobody named yet');
  await page.getByTestId('account-owner-select').selectOption(ids.rep);
  await page.getByTestId('account-owner-save').click();
  await expect(page.getByTestId('account-owner-saved')).toContainText(`AO Rep ${STAMP}`);
  await expect(page.getByTestId('company-detail-owner')).toContainText(`AO Rep ${STAMP}`);

  // Only an active admin or rep of this org, and only an account of this org.
  const put = (company: string, ownerId: string) => page.request.put(`/api/companies/${company}/owner`, { data: { ownerId } });
  for (const id of [ids.foreign, ids.lead]) {
    const res = await put(ids.company, id);
    expect(res.status()).toBe(400);
    expect((await res.json()).code).toBe('invalid_owner');
  }
  expect((await put(ids.foreignCompany, ids.rep)).status()).toBe(404);
  expect((await prisma.company.findUnique({ where: { id: ids.company } }))!.accountOwnerId).toBe(ids.rep);
});

test('the owner sees and opens it without a record there, but cannot give it away', async ({ page }) => {
  test.slow();
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, E.rep, PASSWORD, '/sales');
  await gotoSettled(page, '/sales/accounts');
  await expect(page.getByTestId(`sales-account-owner-${ids.company}`)).toHaveText('You');
  await gotoSettled(page, `/sales/accounts/${ids.company}`);
  await expect(page.getByTestId('company-detail-owner')).toContainText(`AO Rep ${STAMP}`);
  await expect(page.getByTestId('account-owner-form')).toHaveCount(0);
  expect((await page.request.put(`/api/companies/${ids.company}/owner`, { data: { ownerId: null } })).status()).toBe(403);
});

test('a colleague has it neither in the list nor by its address', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, E.other, PASSWORD, '/sales');
  await gotoSettled(page, '/sales/accounts');
  await expect(page.getByTestId('sales-accounts-empty')).toBeVisible();
  expect((await page.goto(`/sales/accounts/${ids.company}`))!.status()).toBe(404);
});

test('the sales dispatcher may name it too, and clear it', async ({ page }) => {
  test.slow();
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, E.dispatcher, PASSWORD, '/sales');
  await gotoSettled(page, `/sales/accounts/${ids.company}`);
  await page.getByTestId('account-owner-select').selectOption('');
  await page.getByTestId('account-owner-save').click();
  await expect(page.getByTestId('company-detail-owner')).toContainText('Nobody named yet');
  expect((await prisma.company.findUnique({ where: { id: ids.company } }))!.accountOwnerId).toBeNull();
});
