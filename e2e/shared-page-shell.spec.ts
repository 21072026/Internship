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

// #4180: a menu longer than the window opened at its top on every page.
test('the menu opens on the active row, and a page ends clear of the feedback button', async ({ page }) => {
  const email = uniqueEmail('shell-menu');
  await seedUser(email, 'Shell123!', 'MENTOR', 'Shell Menu');
  try {
    await page.setViewportSize({ width: 1280, height: 620 });
    await signInAndSettle(page, email, 'Shell123!', '/mentor');
    await gotoSettled(page, '/mentor/feedback');
    const row = page.locator('aside a[aria-current="page"]');
    await expect(row).toHaveAttribute('href', '/mentor/feedback');
    await expect(row).toBeInViewport({ ratio: 1 });
    // The menu scrolled, the page did not.
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    await page.setViewportSize({ width: 390, height: 844 });
    await gotoSettled(page, '/account');
    const button = page.getByTestId('feedback-open');
    await expect(button).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const last = (await page.locator('#main-content .rounded-xl').last().boundingBox())!;
    expect(last.y + last.height).toBeLessThanOrEqual((await button.boundingBox())!.y);
  } finally {
    await cleanupByEmail(email);
  }
});

// Behind a tab the highlighted row is the section (`aria-current="true"`), and
// the menu stayed at its top there: 26 admin pages showed no highlighted row.
test('the admin menu shows the section of a page behind a tab', async ({ page }) => {
  const email = uniqueEmail('shell-admin-menu');
  await seedUser(email, 'Shell123!', 'ADMIN', 'Shell Admin Menu');
  try {
    await page.setViewportSize({ width: 1280, height: 620 });
    await signInAndSettle(page, email, 'Shell123!', '/admin');
    for (const [path, row] of [['/admin/insights', '/admin/analytics'], ['/admin/mail-log', '/admin/activity'], ['/admin/plan-requests', '/admin/organizations']]) {
      await gotoSettled(page, path);
      const active = page.locator('aside nav a[aria-current]');
      await expect(active, path).toHaveAttribute('href', row);
      await expect(active, path).toBeInViewport({ ratio: 1 });
    }
  } finally {
    await cleanupByEmail(email);
  }
});
