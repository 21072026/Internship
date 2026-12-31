import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { acceptConfirmDialog } from './helpers/confirm';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

const PASSWORD = 'SuccessNotes123!';
const STAMP = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

// #4906: a row that leaves the list says where it went, and the step can be taken back.
test.describe('What happened after an account action', () => {
  test.use({ serviceWorkers: 'block' });
  const admin = uniqueEmail('notes-admin');
  const mentor = uniqueEmail('notes-mentor');
  let orgId = '';
  let mentorId = '';

  test.beforeAll(async () => {
    orgId = (await prisma.organization.create({ data: { name: `Notes ${STAMP}`, slug: `notes-${STAMP}` } })).id;
    await seedUser(admin, PASSWORD, 'ADMIN', 'Notes Admin', orgId);
    mentorId = (await seedUser(mentor, 'x', 'MENTOR', 'Notes Mentor', orgId)).id;
  });
  test.afterAll(async () => {
    for (const email of [mentor, admin]) await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: orgId } });
  });

  const active = async () => (await prisma.user.findUniqueOrThrow({ where: { id: mentorId } })).isActive;

  test('users: a deactivated account can be brought back at once', async ({ page }) => {
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    await page.goto('/admin/users');
    const row = page.getByTestId(`user-row-${mentorId}`);
    await page.getByTestId(`user-actions-${mentorId}`).click();
    await row.getByRole('button', { name: 'Deactivate' }).click();
    const stack = page.getByTestId('toast-stack');
    await expect(stack).toContainText('Notes Mentor is deactivated');
    await expect(row).toHaveCount(0);
    expect(await active()).toBe(false);
    await stack.getByRole('button', { name: 'Undo' }).click();
    await expect(row).toBeVisible();
    await expect(stack).toContainText('Notes Mentor is active again');
    expect(await active()).toBe(true);
  });

  test('users: signing someone out everywhere is confirmed', async ({ page }) => {
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    await page.goto('/admin/users');
    await page.getByTestId(`user-actions-${mentorId}`).click();
    await page.getByTestId(`user-row-${mentorId}`).getByRole('button', { name: /sign out/i }).click();
    await acceptConfirmDialog(page);
    await expect(page.getByTestId('toast-stack')).toContainText('Notes Mentor is signed out on every device');
  });

  test('mentors: the same note and the same way back', async ({ page }) => {
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    await page.goto('/admin/mentors');
    await page.getByRole('button', { name: 'Deactivate', exact: true }).click();
    const stack = page.getByTestId('toast-stack');
    await expect(stack).toContainText('Notes Mentor is deactivated');
    await stack.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(active).toBe(true);
  });
});
