import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle, gotoSettled, asHost, MARKETING_HOST } from './helpers/auth';
import { defaultTemplateForVertical, templateStagePayload } from '../src/lib/programTemplates';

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
  gone: uniqueEmail(`ao-gone-${STAMP}`),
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
  await prisma.pipelineStage.deleteMany({ where: { orgId } }).catch(() => {});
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
  // Archived, it leaves the list; a search still finds it, marked.
  await prisma.company.update({ where: { id: ids.company }, data: { archivedAt: new Date() } });
  await gotoSettled(page, '/sales/accounts');
  await expect(page.getByTestId('sales-accounts')).toBeVisible();
  await expect(page.getByTestId(`sales-account-${ids.company}`)).toHaveCount(0);
  await gotoSettled(page, `/sales/accounts?q=${encodeURIComponent(`AO Quiet ${STAMP}`)}`);
  await expect(page.getByTestId(`sales-account-${ids.company}`)).toContainText('Archive');
  await prisma.company.update({ where: { id: ids.company }, data: { archivedAt: null } });
  await gotoSettled(page, `/sales/accounts/${ids.company}`);
  await expect(page.getByTestId('company-detail-owner')).toContainText(`AO Rep ${STAMP}`);
  await expect(page.getByTestId('account-owner-form')).toHaveCount(0);
  expect((await page.request.put(`/api/companies/${ids.company}/owner`, { data: { ownerId: null } })).status()).toBe(403);
  // Typing the same company in again points at the account they look after (#4273).
  const again = await page.request.post('/api/sales/leads', { data: { name: `AO Quiet ${STAMP}`, contactPhone: '+49 30 5550199' } });
  expect(again.status()).toBe(409);
  expect(await again.json()).toEqual({ code: 'account_exists', mine: true, companyId: ids.company });
});

test('the account list is searched and paged, and shows the open value and the last contact there (#4273)', async ({ page }) => {
  test.slow();
  const { stages } = templateStagePayload(defaultTemplateForVertical('MARKETING')!);
  await prisma.pipelineStage.createMany({ data: stages.map((s) => ({ ...s, orgId: ids.orgA })) });
  const open = [...stages].sort((x, y) => x.order - y.order)[0].key;
  const won = stages.find((s) => s.isTerminal)!.key;
  const relation = (pipelineStatus: string, valueMinor: number) =>
    prisma.mentorshipRelation.create({
      data: { orgId: ids.orgA, mentorId: ids.rep, menteeId: ids.lead, companyId: ids.company, pipelineStatus, value: { create: { orgId: ids.orgA, valueMinor, currency: 'EUR' } } },
    });
  const deal = await relation(open, 12_300);
  await relation(won, 99_900);
  await prisma.relationValue.update({ where: { relationId: deal.id }, data: { expectedCloseOn: new Date('2026-01-15') } });
  const call = await prisma.interactionLog.create({ data: { relationId: deal.id, type: 'Call', date: new Date(Date.now() - 3 * 86_400_000), notes: 'Rang them' } });
  await prisma.company.update({ where: { id: ids.company }, data: { contactEmail: `buyer-${STAMP}@acme.example` } });
  await prisma.company.createMany({
    data: Array.from({ length: 55 }, (_, i) => ({ orgId: ids.orgA, accountOwnerId: ids.rep, name: `AA Filler ${String(i).padStart(2, '0')} ${STAMP}` })),
  });

  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, E.rep, PASSWORD, '/sales');
  await gotoSettled(page, '/sales/accounts');
  await expect(page.getByTestId('sales-accounts-count')).toHaveText('Companies: 56');
  await expect(page.getByTestId(`sales-account-${ids.company}`)).toHaveCount(0);
  await page.getByTestId('sales-accounts-next').click();
  await expect(page.getByTestId(`sales-account-${ids.company}`)).toBeVisible();

  // By the contact's address; the page number does not survive a new search.
  await page.getByTestId('sales-accounts-search').fill(`buyer-${STAMP}`);
  await page.getByTestId('sales-accounts-search').press('Enter');
  await expect(page.getByTestId('sales-accounts-count')).toHaveText('Companies: 1');
  // The won deal's estimate is not open value.
  await expect(page.getByTestId(`sales-account-value-${ids.company}`)).toHaveText('€123.00');
  await expect(page.getByTestId(`sales-account-contact-${ids.company}`)).toContainText('3');
  await gotoSettled(page, '/sales/accounts?q=nothing-like-this');
  await expect(page.getByTestId('sales-accounts-empty')).toContainText('No company matches.');

  // The account page says the same: the open value, each estimate with its close date, and a way to the lead.
  await gotoSettled(page, `/sales/accounts/${ids.company}`);
  await expect(page.getByTestId('company-detail-open-value')).toHaveText('Open value / month: €123.00');
  await expect(page.getByTestId(`company-detail-relation-value-${deal.id}`)).toContainText('€123.00');
  await expect(page.getByTestId(`company-detail-relation-value-${deal.id}`)).toContainText('Closes');
  await page.getByTestId(`company-detail-interaction-lead-${call.id}`).click();
  await page.waitForURL((u) => u.pathname === `/sales/leads/${deal.id}`);
  await prisma.mentorshipRelation.deleteMany({ where: { companyId: ids.company } });
});

test('a colleague has it neither in the list nor by its address', async ({ page }) => {
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, E.other, PASSWORD, '/sales');
  await gotoSettled(page, '/sales/accounts');
  await expect(page.getByTestId('sales-accounts-empty')).toBeVisible();
  expect((await page.goto(`/sales/accounts/${ids.company}`))!.status()).toBe(404);
  // Inside the sales shell, with the way back to the reader's own companies.
  await expect(page.getByTestId('missing-record').getByRole('link')).toHaveAttribute('href', '/sales/accounts');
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

test('an account whose owner was deactivated says so and is found without an active owner (#4802)', async ({ page }) => {
  const gone = await seedUser(E.gone, PASSWORD, 'MENTOR', `AO Gone ${STAMP}`, ids.orgA);
  await prisma.user.update({ where: { id: gone.id }, data: { isActive: false } });
  const left = await prisma.company.create({ data: { orgId: ids.orgA, name: `AO Left ${STAMP}`, accountOwnerId: gone.id } });
  const kept = await prisma.company.create({ data: { orgId: ids.orgA, name: `AO Left kept ${STAMP}`, accountOwnerId: ids.other } });
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, E.admin, PASSWORD, '/admin');
  await gotoSettled(page, '/admin/companies?owner=none&search=AO%20Left');
  await expect(page.getByTestId(`company-owner-${left.id}`)).toHaveText(`Owner: AO Gone ${STAMP} (deactivated)`);
  await expect(page.getByTestId(`company-select-${kept.id}`)).toHaveCount(0);
  await gotoSettled(page, `/admin/companies/${left.id}`);
  await expect(page.getByTestId('company-detail-owner')).toContainText(`AO Gone ${STAMP} (deactivated)`);
});

test('an admin names one owner for several accounts from the list', async ({ page }) => {
  test.slow();
  const names = [`AO Bulk one ${STAMP}`, `AO Bulk two ${STAMP}`];
  const [one, two] = await Promise.all(names.map((name) => prisma.company.create({ data: { orgId: ids.orgA, name } })));
  await page.context().setExtraHTTPHeaders(asHost(MARKETING_HOST));
  await signInAndSettle(page, E.admin, PASSWORD, '/admin');
  await gotoSettled(page, '/admin/companies?owner=none&search=AO%20Bulk');
  await page.getByTestId(`company-select-${one.id}`).check();
  await expect(page.getByTestId('companies-owner-bar')).toBeVisible();
  await page.getByTestId('companies-select-all').check();
  await page.getByTestId('companies-owner-pick').selectOption(ids.other);
  await page.getByTestId('companies-owner-apply').click();
  // They have an owner now, so the "Nobody" list no longer holds them.
  await expect(page.getByTestId(`company-select-${one.id}`)).toHaveCount(0);
  await page.getByTestId('companies-owner-filter').selectOption('all');
  await expect(page.getByTestId(`company-owner-${two.id}`)).toContainText(`AO Other ${STAMP}`);
  expect(await prisma.activityLog.count({ where: { action: 'company.owner_change', targetId: { in: [one.id, two.id] } } })).toBe(2);

  // Another org's account is skipped, its people are refused, and a rep may not ask at all.
  const put = (companyIds: string[], ownerId: string | null) => page.request.put('/api/companies/owner', { data: { companyIds, ownerId } });
  expect(await (await put([ids.foreignCompany, one.id], null)).json()).toEqual({ updated: 1 });
  expect((await put([one.id], ids.foreign)).status()).toBe(400);
  await page.context().clearCookies();
  await signInAndSettle(page, E.rep, PASSWORD, '/sales');
  expect((await put([one.id], ids.rep)).status()).toBe(403);
});
