import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, gotoSettled } from './helpers/auth';

// #4148: the company shell marks the page on screen, and only that one.
test.afterAll(async () => {
  await prisma.$disconnect();
});

test('the company menu marks the current page', async ({ page }) => {
  const email = uniqueEmail('activelink');
  const user = await seedUser(email, 'CompanyPass123', 'COMPANY', 'Active Link Company');
  const company = await prisma.company.create({ data: { name: `Active Link ${user.id}` } });
  await prisma.user.update({ where: { id: user.id }, data: { companyId: company.id } });
  try {
    await signInAndSettle(page, email, 'CompanyPass123', '/company');
    const current = page.getByTestId('app-drawer').locator('nav a[aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveAttribute('href', '/company');
    await gotoSettled(page, '/company/requisitions');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveAttribute('href', '/company/requisitions');
  } finally {
    await cleanupByEmail(email);
    await prisma.company.deleteMany({ where: { id: company.id } });
  }
});
