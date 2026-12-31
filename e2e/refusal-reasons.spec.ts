import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

const PASSWORD = 'RefusalReasons123!';
const STAMP = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

// #4903: a refused save says why, and the settings form names the field it is about.
test.describe('Why a save was refused', () => {
  test.use({ serviceWorkers: 'block' });
  const admin = uniqueEmail('refusal');
  let orgId = '';

  test.beforeAll(async () => {
    orgId = (await prisma.organization.create({ data: { name: `Refusal ${STAMP}`, slug: `refusal-${STAMP}` } })).id;
    await seedUser(admin, PASSWORD, 'ADMIN', 'Refusal Admin', orgId);
  });
  test.afterAll(async () => {
    await prisma.setting.deleteMany({ where: { orgId } });
    await cleanupByEmail(admin);
    await prisma.organization.deleteMany({ where: { id: orgId } });
  });

  test('settings: the refused field is named, its tab opens and it has the cursor', async ({ page }) => {
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    await page.goto('/admin/settings?tab=notifications');
    const field = page.getByTestId('meeting-reminder-leads');
    await field.fill('one day');
    await page.getByRole('tab', { name: 'General' }).click();
    await expect(field).toBeHidden();
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(page.getByTestId('settings-save-error')).toContainText('Meeting reminders');
    await expect(field).toBeFocused();
    expect(await prisma.setting.count({ where: { orgId } })).toBe(0);
  });

  test('a dropped connection is called that', async ({ page }) => {
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    await page.goto('/admin/settings');
    await page.route('**/api/admin/settings', (route) => (route.request().method() === 'PUT' ? route.abort() : route.continue()));
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(page.getByTestId('settings-save-error')).toContainText('No connection');
  });
});
