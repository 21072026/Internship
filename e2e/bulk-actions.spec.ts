import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { acceptConfirmDialog, cancelConfirmDialog, confirmDialog } from './helpers/confirm';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

const PASSWORD = 'BulkActions123!';
const STAMP = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

// #4900: several rows at once ask first and say how many, and "select all" works
// on a board longer than one request.
test.describe('Bulk actions in the admin area', () => {
  test.use({ serviceWorkers: 'block' });
  const admin = uniqueEmail('bulk-actions');
  const people = [uniqueEmail('bulk-a'), uniqueEmail('bulk-b')];
  let orgId = '';
  let ids: string[] = [];

  test.beforeAll(async () => {
    orgId = (await prisma.organization.create({ data: { name: `Bulk ${STAMP}`, slug: `bulk-${STAMP}` } })).id;
    await seedUser(admin, PASSWORD, 'ADMIN', 'Bulk Admin', orgId);
    ids = [];
    for (const [i, email] of people.entries()) ids.push((await seedUser(email, 'x', 'MENTEE', `Bulk Person ${i}`, orgId)).id);
    await prisma.invitationToken.createMany({
      data: Array.from({ length: 205 }, (_, i) => ({
        token: `bulk-${i}-${STAMP}`, email: `bulk-${i}-${STAMP}@example.com`, role: 'MENTEE' as const, orgId, expiresAt: new Date(Date.now() + 7 * 86_400_000),
      })),
    });
  });
  test.afterAll(async () => {
    await prisma.invitationToken.deleteMany({ where: { orgId } });
    for (const email of [...people, admin]) await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: orgId } });
  });

  test('closing several candidates names the number and can be called off', async ({ page }) => {
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    await page.goto('/admin/candidates');
    for (const id of ids) await page.getByTestId(`candidate-card-${id}`).getByRole('checkbox').check();
    const close = page.getByRole('button', { name: 'Deactivate', exact: true });
    await close.click();
    await expect(confirmDialog(page)).toContainText('Selected: 2');
    await cancelConfirmDialog(page);
    expect(await prisma.user.count({ where: { id: { in: ids }, isActive: true } })).toBe(2);
    await close.click();
    await acceptConfirmDialog(page);
    await expect(page.getByRole('status').filter({ hasText: 'Deactivated: 2' })).toBeVisible();
    await prisma.user.updateMany({ where: { id: { in: ids } }, data: { isActive: true } });
  });

  test('putting several people on the bench says how many changed', async ({ page }) => {
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    await page.goto('/admin/users');
    for (const id of ids) await page.getByTestId(`bench-select-${id}`).check();
    await page.getByTestId('bench-bulk').click();
    await page.getByTestId('bench-confirm').click();
    await expect(page.getByTestId('bench-bar')).toContainText('2 of 2');
  });

  test('all invitations of a long board can be withdrawn at once', async ({ page }) => {
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    await page.goto('/admin/invitations');
    await page.getByTestId('invitations-select-all').check();
    await page.getByTestId('invitations-revoke').click();
    await expect(confirmDialog(page)).toContainText('205');
    await acceptConfirmDialog(page);
    await expect(page.getByTestId('invitations-result')).toContainText('205 of 205');
    expect(await prisma.invitationToken.count({ where: { orgId, revokedAt: null } })).toBe(0);
  });
});
