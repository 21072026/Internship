import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { acceptConfirmDialog } from './helpers/confirm';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

const PASSWORD = 'LastPage123!';

// #4539: a page past the end is not an empty list. The last row of the last page
// may just have been handled, or an old link names a page that is gone.
test.describe('Paged lists past their last page', () => {
  const admin = uniqueEmail('last-page-admin');
  const mentee = uniqueEmail('last-page-mentee');
  const tag = `Last Page ${Date.now()}`;

  test.beforeAll(async () => {
    const boss = await seedUser(admin, PASSWORD, 'ADMIN', `${tag} Admin`);
    const person = await seedUser(mentee, PASSWORD, 'MENTEE', `${tag} Mentee`);
    await prisma.mentorshipRelation.create({ data: { mentorId: boss.id, menteeId: person.id } });
    // One more than a page of 24.
    await prisma.company.createMany({ data: Array.from({ length: 25 }, (_, i) => ({ name: `${tag} Co ${String(i).padStart(2, '0')}` })) });
  });
  test.afterAll(async () => {
    await prisma.company.deleteMany({ where: { name: { startsWith: tag } } });
    await prisma.mentorshipRelation.deleteMany({ where: { mentee: { email: mentee } } });
    await cleanupByEmail(mentee);
    await cleanupByEmail(admin);
  });

  test('an old link lands on the last page that has rows', async ({ page }) => {
    test.setTimeout(90_000);
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    const q = encodeURIComponent(tag);
    for (const url of ['/admin/candidates', '/admin/users', '/admin/mentorship']) {
      await test.step(url, async () => {
        await page.goto(`${url}?search=${q}&page=9`);
        await expect(page.locator('main').getByText(`${tag} Mentee`).filter({ visible: true }).first()).toBeVisible();
        await expect(page).not.toHaveURL(/page=9/);
      });
    }
  });

  test('deleting the only company of the last page shows the page before it', async ({ page }) => {
    await signInAndSettle(page, admin, PASSWORD, '/admin');
    await page.goto(`/admin/companies?search=${encodeURIComponent(tag)}&page=2`);
    const list = page.getByTestId('companies-list');
    const menu = list.locator('[data-testid^="company-actions-"]');
    await expect(menu).toHaveCount(1);
    await menu.click();
    await page.locator('[data-testid^="delete-company-"]').click();
    await acceptConfirmDialog(page);
    await expect(menu).toHaveCount(24);
    await expect(page).not.toHaveURL(/page=2/);
  });
});
