import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, gotoSettled } from './helpers/auth';

// #4155: /account and /notifications wear the reader's own menu, like /todos and
// /messages; a role RoleShell does not draw keeps the bare frame with a way back.

test('a mentor keeps the menu on /notifications and /account, and jumps to a settings section', async ({ page }) => {
  const email = uniqueEmail('shared-shell');
  await seedUser(email, 'Shell123!', 'MENTOR', 'Shared Shell');
  try {
    await signInAndSettle(page, email, 'Shell123!', '/mentor');
    for (const path of ['/notifications', '/account']) {
      await gotoSettled(page, path);
      await expect(page.locator('aside a[href="/mentor/mentees"]').first()).toBeVisible();
      await expect(page.getByTestId('shared-page-back')).toHaveCount(0);
    }
    const sections = page.getByTestId('account-sections');
    // Every entry leads somewhere: a renamed card would leave a dead anchor.
    const hrefs = await sections.locator('a').evaluateAll((els) => els.map((e) => e.getAttribute('href')!));
    expect(hrefs.length).toBeGreaterThan(8);
    for (const h of hrefs) await expect(page.locator(h), h).toHaveCount(1);
    await sections.locator('a[href="#two-factor"]').click();
    await expect(page.getByTestId('two-factor-card')).toBeInViewport();
  } finally {
    await cleanupByEmail(email);
  }
});

test('a company login gets the way back instead of somebody else\'s menu', async ({ page }) => {
  const email = uniqueEmail('shared-shell-co');
  const company = await prisma.company.create({ data: { name: `Shell Co ${Date.now()}` } });
  const user = await seedUser(email, 'Shell123!', 'COMPANY', 'Shell Company');
  await prisma.user.update({ where: { id: user.id }, data: { companyId: company.id } });
  try {
    await signInAndSettle(page, email, 'Shell123!', '/company');
    await gotoSettled(page, '/notifications');
    await expect(page.locator('aside')).toHaveCount(0);
    await expect(page.getByTestId('shared-page-back')).toHaveAttribute('href', '/company');
  } finally {
    await cleanupByEmail(email);
    await prisma.company.delete({ where: { id: company.id } }).catch(() => {});
  }
});
