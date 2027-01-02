import { test, expect } from '@playwright/test';
import { prisma, seedUser, uniqueEmail, cleanupByEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';

/**
 * WCAG 2.4.2 in a browser (#4356): the tab names the page on a full load and
 * after a move inside the app, where the root layout itself is not rendered
 * again. The list of names is `page-titles.unit.spec.ts`.
 */
const PW = 'PageTitles123!';
const email = uniqueEmail('page-titles');

test.afterAll(async () => {
  await cleanupByEmail(email);
  await prisma.$disconnect();
});

test('the tab follows the page through the menu and back', async ({ page }) => {
  await seedUser(email, PW, 'MENTOR', 'Page Titles');
  await signInAndSettle(page, email, PW, '/mentor');
  await expect(page).toHaveTitle(/^Dashboard · /);
  await page.locator('aside a[href="/mentor/board"]').first().click();
  await expect(page).toHaveURL(/\/mentor\/board/);
  await expect(page).toHaveTitle(/^(?!Dashboard).+ · /);
  const board = await page.title();
  await page.goBack();
  await expect(page).toHaveTitle(/^Dashboard · /);
  await page.goForward();
  await expect(page).toHaveTitle(board);
});

test('the tab of an open record carries its name, and gives it back to the list', async ({ page }) => {
  const admin = uniqueEmail('page-titles-admin');
  const mentee = uniqueEmail('page-titles-mentee');
  try {
    await seedUser(admin, PW, 'ADMIN', 'Page Titles Admin');
    const person = await seedUser(mentee, PW, 'MENTEE', 'Tab Name Person');
    await signInAndSettle(page, admin, PW, '/admin');
    await page.goto(`/admin/candidates/${person.id}`);
    await expect(page).toHaveTitle(/^Tab Name Person · (?!Candidates).+/);
    await page.locator('aside a[href="/admin/candidates"]').first().click();
    await expect(page).toHaveURL(/\/admin\/candidates(\?|$)/);
    await expect(page).toHaveTitle(/^Candidates · /);
    await page.goBack();
    await expect(page).toHaveTitle(/^Tab Name Person · /);
    await page.goForward();
    await expect(page).toHaveTitle(/^Candidates · /);
  } finally {
    for (const address of [mentee, admin]) await cleanupByEmail(address);
  }
});
