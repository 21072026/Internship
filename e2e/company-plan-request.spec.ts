import { test, expect } from '@playwright/test';
import bcrypt from 'bcryptjs';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { gotoSettled, signInAndSettle } from './helpers/auth';

// A company that meets a plan wall asks for the plan where it stands, and the
// request waits in the list the admins answer from.
const PW = 'PlanRequest123';
const stamp = Date.now();
const ownerEmail = uniqueEmail('plan-owner');
const managerEmail = uniqueEmail('plan-manager');
const adminEmail = uniqueEmail('plan-admin');
const otherAdminEmail = uniqueEmail('plan-other-admin');
const orgIds: string[] = [];
let companyId = '';

test.beforeAll(async () => {
  for (const n of ['a', 'b']) {
    orgIds.push((await prisma.organization.create({ data: { name: `Plan Org ${n} ${stamp}`, slug: `plan-org-${n}-${stamp}` } })).id);
  }
  companyId = (await prisma.company.create({ data: { name: `Plan Asker ${stamp}`, orgId: orgIds[0] } })).id;
  const password = await bcrypt.hash(PW, 10);
  for (const [email, fullName] of [[ownerEmail, 'Olga Owner'], [managerEmail, 'Hans Manager']]) {
    await prisma.user.create({ data: { email, password, fullName, role: 'COMPANY', companyId, orgId: orgIds[0], skills: [], preferredLanguage: 'en' } });
  }
  const manager = await prisma.user.findFirstOrThrow({ where: { email: managerEmail } });
  await prisma.companyMembership.create({ data: { companyId, userId: manager.id, seatRole: 'HIRING_MANAGER', orgId: orgIds[0] } });
  for (const [i, email] of [adminEmail, otherAdminEmail].entries()) {
    const admin = await seedUser(email, PW, 'ADMIN', 'Plan Admin');
    await prisma.user.update({ where: { id: admin.id }, data: { orgId: orgIds[i] } });
  }
});

test.afterAll(async () => {
  await prisma.companyInquiry.deleteMany({ where: { convertedCompanyId: companyId } });
  await prisma.companyMembership.deleteMany({ where: { companyId } });
  for (const email of [ownerEmail, managerEmail, adminEmail, otherAdminEmail]) await cleanupByEmail(email);
  await prisma.company.deleteMany({ where: { id: companyId } });
  for (const id of orgIds) await prisma.organization.delete({ where: { id } }).catch(() => {});
  await prisma.$disconnect();
});

test('a company asks for a plan at the wall, once, and only its own admins see it', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await signInAndSettle(page, ownerEmail, PW, '/company');
  await page.getByTestId('company-search-yourself').click();
  await page.waitForURL('**/company/talent-pool');
  await page.getByTestId('upgrade-prompt-request').click();
  await expect(page.getByTestId('upgrade-prompt-company-sent')).toBeVisible();
  await gotoSettled(page, '/company/talent-pool');
  await expect(page.getByTestId('upgrade-prompt-company-sent')).toBeVisible();
  await expect(page.getByTestId('upgrade-prompt-request')).toHaveCount(0);

  // Asking again keeps the one request; an unknown plan is refused.
  expect((await page.request.post('/api/company/plan-request', { data: { plan: 'employer_plus' } })).status()).toBe(200);
  expect((await page.request.post('/api/company/plan-request', { data: { plan: 'community' } })).status()).toBe(400);
  const rows = await prisma.companyInquiry.findMany({ where: { convertedCompanyId: companyId } });
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ status: 'NEW', orgId: orgIds[0], message: '[Plan: Employer Plus]', contactName: 'Olga Owner' });

  // Nothing was switched on.
  expect((await page.request.get('/api/company/talent-pool')).status()).toBe(403);

  const context = await browser.newContext();
  try {
    const admin = await context.newPage();
    await signInAndSettle(admin, adminEmail, PW, '/admin');
    await gotoSettled(admin, '/admin/company-inquiries');
    const list = admin.getByTestId('company-inquiries-list');
    await expect(list).toContainText('[Plan: Employer Plus]');
    await expect(admin.getByTestId(`inquiry-converted-${rows[0].id}`)).toContainText(`Plan Asker ${stamp}`);
    await expect(list.getByRole('button', { name: 'Mark as contacted' })).toBeVisible();
    await gotoSettled(admin, `/admin/companies/${companyId}`);
    await expect(admin.getByTestId('sales-lead-enquiry')).toContainText('sent from their account');
  } finally {
    await context.close();
  }

  const otherContext = await browser.newContext();
  try {
    const other = await otherContext.newPage();
    await signInAndSettle(other, otherAdminEmail, PW, '/admin');
    const seen = await (await other.request.get('/api/admin/company-inquiries')).json();
    expect((seen.items as { id: string }[]).map((i) => i.id)).not.toContain(rows[0].id);
    expect((await other.request.post('/api/company/plan-request', { data: { plan: 'employer' } })).status()).toBe(403);
  } finally {
    await otherContext.close();
  }
});

test('a colleague whose role excludes the pool reads that, not "not in your plan"', async ({ page }) => {
  await signInAndSettle(page, managerEmail, PW, '/company');
  await gotoSettled(page, '/company/talent-pool');
  await expect(page.getByTestId('talent-pool-seat')).toBeVisible();
  await expect(page.getByTestId('upgrade-prompt')).toHaveCount(0);
  expect((await page.request.post('/api/company/plan-request', { data: { plan: 'employer' } })).status()).toBe(403);
});
