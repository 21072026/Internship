import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cancelConfirmDialog, acceptConfirmDialog } from './helpers/confirm';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

const PASSWORD = 'FieldKeys123!';

// #4893: Enter did nothing in the fields of an admin panel that is no form, and
// one click withdrew an invitation without a question.
test.describe('Fields answer Enter, and withdrawing asks first', () => {
  const admin = uniqueEmail('field-keys');
  const invited = uniqueEmail('field-keys-invited');
  const slug = `field-keys-${Date.now()}`;
  let orgId = '';
  test.beforeAll(async () => {
    orgId = (await prisma.organization.create({ data: { name: 'Field Keys Org', slug } })).id;
    const user = await seedUser(admin, PASSWORD, 'ADMIN', 'Field Keys Admin');
    await prisma.user.update({ where: { id: user.id }, data: { orgId } });
    await prisma.invitationToken.create({ data: { orgId, email: invited, role: 'MENTEE', token: `field-keys-${Date.now()}`, expiresAt: new Date(Date.now() + 7 * 86_400_000), invitedById: user.id } });
  });
  test.afterAll(async () => {
    await prisma.invitationToken.deleteMany({ where: { orgId } });
    await prisma.matchRound.deleteMany({ where: { orgId } });
    await cleanupByEmail(admin);
    await prisma.organization.deleteMany({ where: { id: orgId } });
  });

  test('Enter creates a round; with nothing typed it does nothing', async ({ page }) => {
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    await page.goto('/admin/matching/rounds');
    const name = page.getByTestId('round-name');
    await name.press('Enter');
    await expect(page.getByTestId('round-create')).toBeDisabled();
    await expect(page).toHaveURL(/rounds$/);
    await name.fill('Made with Enter');
    await name.press('Enter');
    await expect(page).toHaveURL(/rounds\/[^/]+$/);
    expect(await prisma.matchRound.count({ where: { orgId, name: 'Made with Enter' } })).toBe(1);
  });

  test('an invitation is withdrawn only after a yes', async ({ page }) => {
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    await page.goto('/admin/invite');
    const withdraw = page.locator('main').getByRole('button', { name: 'Cancel', exact: true }).first();
    await withdraw.click();
    await cancelConfirmDialog(page);
    expect(await prisma.invitationToken.count({ where: { orgId, email: invited } })).toBe(1);
    await withdraw.click();
    await acceptConfirmDialog(page);
    await expect(page.locator('main').getByText(invited)).toHaveCount(0);
  });
});
