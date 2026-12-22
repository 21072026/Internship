import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle, gotoSettled } from './helpers/auth';

// #4155: /account and /notifications wear the reader's own menu, like /todos and
// /messages; a company wears its own portal's menu there (#4169).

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

test('a company login wears its own menu on the shared pages, never the mentee\'s', async ({ page }) => {
  const email = uniqueEmail('shared-shell-co');
  const company = await prisma.company.create({ data: { name: `Shell Co ${Date.now()}` } });
  const user = await seedUser(email, 'Shell123!', 'COMPANY', 'Shell Company');
  await prisma.user.update({ where: { id: user.id }, data: { companyId: company.id } });
  try {
    await signInAndSettle(page, email, 'Shell123!', '/company');
    for (const path of ['/messages', '/todos', '/notifications', '/announcements', '/account']) {
      await gotoSettled(page, path);
      await expect(page.locator('aside a[href="/company/requisitions"]').first(), path).toBeVisible();
      await expect(page.locator('aside a[href^="/portal"]'), path).toHaveCount(0);
    }
  } finally {
    await cleanupByEmail(email);
    await prisma.company.delete({ where: { id: company.id } }).catch(() => {});
  }
});

test('the profile form keeps a zone its list lacks, and offers the browser\'s when none is saved', async ({ browser }) => {
  const email = uniqueEmail('shared-shell-tz');
  const user = await seedUser(email, 'Shell123!', 'MENTOR', 'Zone Mentor');
  await prisma.user.update({ where: { id: user.id }, data: { timezone: 'UTC' } });
  const context = await browser.newContext({ timezoneId: 'Europe/Berlin' });
  const page = await context.newPage();
  try {
    await signInAndSettle(page, email, 'Shell123!', '/mentor');
    await gotoSettled(page, '/mentor/profile');
    await expect(page.locator('select[name="timezone"]')).toHaveValue('UTC');
    await prisma.user.update({ where: { id: user.id }, data: { timezone: null } });
    await gotoSettled(page, '/mentor/profile');
    await expect(page.locator('select[name="timezone"]')).toHaveValue('Europe/Berlin');
  } finally {
    await context.close();
    await cleanupByEmail(email);
  }
});
