import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';

// A list that was cut says so and offers the rest, and a button that deletes
// something asks first.
const stamp = Date.now().toString(36).toUpperCase();
const slug = `cut-${stamp.toLowerCase()}`;
const admin = uniqueEmail('cut-admin');
let orgId = '';

test.beforeAll(async () => {
  orgId = (await prisma.organization.create({ data: { name: `Cut lists ${stamp}`, slug } })).id;
  const { id } = await seedUser(admin, 'AdminPass123', 'ADMIN', 'Cut Admin');
  await prisma.user.update({ where: { id }, data: { orgId } });
  await prisma.companyInquiry.createMany({
    data: Array.from({ length: 103 }, (_, i) => ({
      orgId, companyName: `Cut Company ${stamp} ${i}`, contactName: 'Cut Contact', email: `cut-${stamp}-${i}@example.com`,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
    })),
  });
  await prisma.subscriber.createMany({
    data: Array.from({ length: 1002 }, (_, i) => ({
      id: `cut-sub-${stamp}-${i}`, orgId, email: `cut-sub-${stamp.toLowerCase()}-${i}@example.com`, role: 'MENTEE' as const, locale: 'en', consent: true, consentAt: new Date(), consentTextVersion: 'test', unsubscribeTokenHash: `${stamp}-${i}`,
    })),
  });
});

test.afterAll(async () => {
  await prisma.subscriber.deleteMany({ where: { orgId } });
  await prisma.companyInquiry.deleteMany({ where: { orgId } });
  await prisma.source.deleteMany({ where: { orgId } });
  await cleanupByEmail(admin);
  await prisma.organization.delete({ where: { id: orgId } }).catch(() => null);
  await prisma.$disconnect();
});

test('a company inquiry beyond the first hundred can be reached', async ({ page }) => {
  await signInAndSettle(page, admin, 'AdminPass123', '/admin');
  await page.goto('/admin/company-inquiries');
  await expect(page.getByTestId('list-cap-note')).toContainText('The first 100 entries are shown.');
  await expect(page.locator(`a[href*="cut-${stamp}-0@"]`)).toHaveCount(0);

  await page.getByTestId('list-cap-more').click();
  await expect(page.locator(`a[href*="cut-${stamp}-0@"]`).first()).toBeVisible();
  await expect(page.getByTestId('list-cap-note')).toHaveCount(0);
});

test('the subscriber file holds every subscriber, the screen says it does not', async ({ page }) => {
  await signInAndSettle(page, admin, 'AdminPass123', '/admin');
  const csv = await (await page.request.get('/api/admin/subscribers?format=csv')).text();
  expect(csv.split('\n')).toHaveLength(1003); // the header line and 1002 people

  await page.goto('/admin/subscribers');
  await expect(page.getByTestId('subscribers-capped')).toContainText('1000');

  // Nobody has confirmed, so that state is empty; the search finds one address.
  await page.getByTestId('subscribers-state-confirmed').click();
  await expect(page).toHaveURL(/state=CONFIRMED/);
  await page.getByTestId('empty-no-matches').getByRole('button').click();
  await page.getByTestId('subscribers-search').fill(`${stamp.toLowerCase()}-777@`);
  await expect(page.getByTestId('subscribers-table').getByRole('row')).toHaveCount(2);
  await expect(page.getByTestId('subscribers-state-pending')).toContainText(': 1');
});

test('deleting a source asks first, and Cancel keeps it', async ({ page }) => {
  const source = await prisma.source.create({ data: { orgId, name: `Cut Source ${stamp}` } });
  await signInAndSettle(page, admin, 'AdminPass123', '/admin');
  await page.goto('/admin/sources');
  const row = page.getByTestId(`source-row-${source.id}`);

  await row.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByTestId('confirm-dialog')).toContainText(`Cut Source ${stamp}`);
  await page.getByTestId('confirm-dialog-cancel').click();
  await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
  expect(await prisma.source.count({ where: { id: source.id } })).toBe(1);

  await row.getByRole('button', { name: 'Delete' }).click();
  await page.getByTestId('confirm-dialog-confirm').click();
  await expect(row).toHaveCount(0);
  expect(await prisma.source.count({ where: { id: source.id } })).toBe(0);
});
