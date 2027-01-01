import { test, expect, type Locator } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

const PASSWORD = 'Stacked123!';

// A row table with controls is read block by block on a phone: as a strip that
// scrolls sideways it hid its switches and menus behind the right edge.
test.describe('Admin row tables on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  const admin = uniqueEmail('stacked-admin');
  const observer = uniqueEmail('stacked-observer');
  const invited = uniqueEmail('stacked-invited');
  const slug = `stacked-${Date.now()}`;
  let orgId = '';

  test.beforeAll(async () => {
    const org = await prisma.organization.create({ data: { name: 'Stacked Programme', slug } });
    orgId = org.id;
    await seedUser(admin, PASSWORD, 'ADMIN', 'Stacked Admin', orgId);
    const other = await seedUser(observer, PASSWORD, 'ADMIN', 'Stacked Observer', orgId);
    await prisma.user.update({ where: { id: other.id }, data: { adminLevel: 'OBSERVER' } });
    await prisma.invitationToken.create({
      data: { email: invited, role: 'MENTEE', orgId, token: `${slug}-token`, expiresAt: new Date(Date.now() + 86_400_000) },
    });
  });
  test.afterAll(async () => {
    await prisma.invitationToken.deleteMany({ where: { orgId } });
    for (const email of [admin, observer]) await cleanupByEmail(email);
    await prisma.organization.deleteMany({ where: { id: orgId } });
  });

  const inside = async (control: Locator) => {
    await expect(control).toBeVisible();
    const box = (await control.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  };

  test('menus, switches and boxes lie inside the screen', async ({ page }) => {
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    await page.goto('/admin/users');
    await inside(page.getByTestId('admin-roles-panel').locator('select').first());

    await page.goto('/admin/ai');
    const row = page.locator('[data-testid^="ai-switch-row-"]').first();
    await inside(row.getByRole('switch'));
    await inside(row.getByRole('spinbutton'));

    await page.goto('/admin/invitations');
    await expect(page.getByTestId('invitations-select-all')).toBeHidden();
    const all = page.getByTestId('invitations-select-all-phone');
    await inside(all);
    await all.check();
    await expect(page.getByRole('checkbox', { name: invited })).toBeChecked();
  });
});
