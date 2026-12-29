import { test, expect } from '@playwright/test';
import { gotoSettled, signInAndSettle } from './helpers/auth';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';

// docs/lists.md: a list's filters and page are in its address, so Back, a reload
// and a shared link return to the same rows.

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('Back from a record returns to the filtered page of the list', async ({ page }) => {
  const stamp = Date.now().toString(36);
  const adminEmail = uniqueEmail('lststadm');
  const prefix = `lstst${stamp}`;
  await seedUser(adminEmail, 'AdminPass123', 'ADMIN', 'List Admin');
  // More than one page (24 a page).
  await prisma.user.createMany({
    data: Array.from({ length: 30 }, (_, i) => ({
      email: `${prefix}-${i}@example.com`, password: 'x', fullName: `Listing ${stamp} ${i}`, role: 'MENTEE' as const, skills: [], emailVerified: true, isActive: true,
    })),
  });
  try {
    await signInAndSettle(page, adminEmail, 'AdminPass123', '/admin');
    await gotoSettled(page, '/admin/candidates');
    const list = page.getByTestId('candidates-desktop-list');
    const search = page.getByTestId('candidates-search-input');
    await expect(async () => {
      await search.fill('');
      await search.fill(`Listing ${stamp}`);
      await expect(page).toHaveURL(/search=Listing/, { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await page.getByRole('button', { name: /^(Next|Sonraki|Weiter)$/ }).click();
    await expect(page).toHaveURL(/page=2/);
    const cards = list.locator('[data-testid^="candidate-card-"]');
    await expect(cards).toHaveCount(6);

    await cards.last().locator('a[href^="/admin/candidates/"]').first().click();
    await page.waitForURL((u) => /^\/admin\/candidates\/.+/.test(u.pathname));
    await page.goBack();
    await expect(search).toHaveValue(`Listing ${stamp}`);
    await expect(page).toHaveURL(/page=2/);
    await expect(cards).toHaveCount(6);

    // A new filter starts at page 1; the menu link opens the plain list.
    await search.fill(`Listing ${stamp} 1`);
    await expect(page).not.toHaveURL(/page=/);
    await page.locator('nav a[href="/admin/candidates"]').first().click();
    await expect(search).toHaveValue('');
  } finally {
    await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
    await cleanupByEmail(adminEmail);
  }
});
