import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAsFreshUser } from './helpers/auth';

// #4190: a list must show the answer to the filter on screen. The first request
// is held until the second has been answered, which is what a slow server does.

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('a slow answer for the previous tab does not replace the list of the current one', async ({ page }) => {
  const adminEmail = uniqueEmail('stale-admin');
  const archivedEmail = uniqueEmail('stale-archived');
  const admin = await seedUser(adminEmail, 'AdminPass123', 'ADMIN', 'Stale Admin');
  const archived = await seedUser(archivedEmail, 'x', 'MENTEE', 'Stale Archived');
  await prisma.user.update({ where: { id: archived.id }, data: { isActive: false } });

  try {
    await signInAsFreshUser(page, adminEmail, 'AdminPass123', '/admin');

    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    let heldAnswers = 0;
    await page.route(/\/api\/users\?.*status=active/, async (route) => {
      const response = await route.fetch();
      await held;
      await route.fulfill({ response });
      heldAnswers += 1;
    });

    await page.goto('/admin/users');
    await page.getByTestId('status-view-archived').click();
    const row = page.getByTestId(`user-row-${archived.id}`);
    await expect(row).toBeVisible();

    const late = page.waitForResponse((r) => /\/api\/users\?.*status=active/.test(r.url()));
    release();
    await late;
    await expect.poll(() => heldAnswers).toBeGreaterThan(0);
    // The late answer has arrived; give React the time in which it used to overwrite the list.
    await page.waitForTimeout(500);
    await expect(row).toBeVisible();
    await expect(page.getByTestId(`user-row-${admin.id}`)).toHaveCount(0); // active, so never on this tab
  } finally {
    await cleanupByEmail(archivedEmail);
    await cleanupByEmail(adminEmail);
  }
});
