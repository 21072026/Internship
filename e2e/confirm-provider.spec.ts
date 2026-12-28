import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { gotoSettled, signInAndSettle } from './helpers/auth';
import { acceptConfirmDialog, cancelConfirmDialog, confirmDialog } from './helpers/confirm';

// #4210: the app-wide confirm. Cancel, Escape and leaving the page are all "no";
// only the named action goes ahead.

const PASSWORD = 'ConfirmAsk123';
const stamp = Date.now();
const ownerEmail = uniqueEmail('confirm-owner');
const mateEmail = uniqueEmail('confirm-mate');
let orgId = '';
let companyId = '';
let mateId = '';

test.beforeAll(async () => {
  orgId = (await prisma.organization.create({ data: { name: `Confirm ${stamp}`, slug: `confirm-${stamp}` } })).id;
  companyId = (await prisma.company.create({ data: { name: `Confirm Co ${stamp}`, orgId } })).id;
  const owner = await seedUser(ownerEmail, PASSWORD, 'COMPANY', 'Confirm Owner', orgId);
  mateId = (await seedUser(mateEmail, PASSWORD, 'COMPANY', 'Confirm Mate', orgId)).id;
  await prisma.user.updateMany({ where: { id: { in: [owner.id, mateId] } }, data: { companyId } });
});

test.afterAll(async () => {
  for (const email of [ownerEmail, mateEmail]) await cleanupByEmail(email).catch(() => {});
  await prisma.company.delete({ where: { id: companyId } }).catch(() => {});
  await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
  await prisma.$disconnect();
});

test('removing a teammate asks in the app, and only the named action removes', async ({ page }) => {
  await signInAndSettle(page, ownerEmail, PASSWORD, '/company');
  await gotoSettled(page, '/company/team');
  let deletes = 0;
  page.on('request', (r) => { if (r.method() === 'DELETE') deletes++; });
  const row = page.getByTestId(`company-team-member-${mateId}`);
  const remove = row.getByRole('button', { name: 'Remove' });

  await remove.click();
  await expect(confirmDialog(page).getByTestId('confirm-dialog-confirm')).toHaveText('Remove');
  await cancelConfirmDialog(page);
  await remove.click();
  await expect(confirmDialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(confirmDialog(page)).toHaveCount(0);
  await expect(remove).toBeFocused();
  expect(deletes).toBe(0);

  // The question does not outlive the page that asked it.
  await page.goto('/company');
  await page.locator('a[href="/company/team"]').first().click();
  await remove.click();
  await expect(confirmDialog(page)).toBeVisible();
  await page.goBack();
  await expect(confirmDialog(page)).toHaveCount(0);
  expect(deletes).toBe(0);

  await gotoSettled(page, '/company/team');
  await remove.click();
  await acceptConfirmDialog(page);
  await expect(row).toHaveCount(0);
  expect(deletes).toBe(1);
});
