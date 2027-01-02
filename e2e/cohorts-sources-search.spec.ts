import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { openNewItem } from './helpers/newItem';

test.afterAll(async () => {
  await prisma.$disconnect();
});

// #474: admin/cohorts and admin/sources need a search box like the other
// admin list pages, filtering client-side by name (case-insensitive).
test('admin filters cohorts by name via the search box', async ({ page }) => {
  const adminEmail = uniqueEmail('cs-admin');
  await seedUser(adminEmail, 'AdminPass123', 'ADMIN', 'CS Admin');
  const cohortA = await prisma.cohort.create({ data: { name: 'Autumn Interns 2026' } });
  const cohortB = await prisma.cohort.create({ data: { name: 'Winter Batch' } });

  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', adminEmail);
    await page.fill('input[type="password"]', 'AdminPass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });

    await page.goto('/admin/cohorts');
    const table = page.locator('table');
    await expect(table.getByText('Autumn Interns 2026')).toBeVisible();
    await expect(table.getByText('Winter Batch')).toBeVisible();

    await page.fill('[data-testid="cohort-search"]', 'autumn');
    await expect(table.getByText('Autumn Interns 2026')).toBeVisible();
    await expect(table.getByText('Winter Batch')).toHaveCount(0);
  } finally {
    await prisma.cohort.deleteMany({ where: { id: { in: [cohortA.id, cohortB.id] } } });
    await cleanupByEmail(adminEmail);
  }
});

test('admin filters referral sources by name via the search box', async ({ page }) => {
  const adminEmail = uniqueEmail('cs-admin2');
  await seedUser(adminEmail, 'AdminPass123', 'ADMIN', 'CS Admin 2');
  const sourceA = await prisma.source.create({ data: { name: 'LinkedIn Campaign' } });
  const sourceB = await prisma.source.create({ data: { name: 'University Career Fair' } });

  try {
    await page.goto('/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', adminEmail);
    await page.fill('input[type="password"]', 'AdminPass123');
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });

    await page.goto('/admin/sources');
    const table = page.locator('table');
    await expect(table.getByText('LinkedIn Campaign')).toBeVisible();
    await expect(table.getByText('University Career Fair')).toBeVisible();

    await page.fill('[data-testid="source-search"]', 'linkedin');
    await expect(table.getByText('LinkedIn Campaign')).toBeVisible();
    await expect(table.getByText('University Career Fair')).toHaveCount(0);

    // A new one is shown, whatever the search was.
    await openNewItem(page);
    const form = page.getByTestId('new-item-form');
    await form.locator('#name').fill('Bootcamp Partner');
    await form.locator('button[type="submit"]').click();
    await expect(table.getByText('Bootcamp Partner')).toBeVisible();
    await expect(page.getByTestId('source-search')).toHaveValue('');
  } finally {
    await prisma.source.deleteMany({ where: { OR: [{ id: { in: [sourceA.id, sourceB.id] } }, { name: 'Bootcamp Partner' }] } });
    await cleanupByEmail(adminEmail);
  }
});
