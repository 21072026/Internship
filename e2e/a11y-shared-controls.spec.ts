import { test, expect, type Page } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { gotoSettled, signInAndSettle } from './helpers/auth';

// Keyboard and screen-reader behaviour of the controls every screen shares:
// the phone drawer, the account menu, the tab strips, form errors, toasts.
// axe sees none of this — it reads one frozen DOM and presses no key.

const PW = 'SharedControls123!';
let admin: string;

test.beforeAll(async () => {
  admin = uniqueEmail('a11y-controls');
  await seedUser(admin, PW, 'ADMIN', 'Shared Controls');
});

test.afterAll(async () => {
  await cleanupByEmail(admin);
  await prisma.$disconnect();
});

const focusIsIn = (page: Page, testId: string) =>
  page.evaluate((id) => !!document.activeElement?.closest(`[data-testid="${id}"]`), testId);

test('the closed phone drawer is out of the tab order; the open one keeps focus and gives it back', async ({ page }) => {
  await signInAndSettle(page, admin, PW, '/admin');
  await page.setViewportSize({ width: 390, height: 800 });
  await gotoSettled(page, '/admin/tags');
  const drawer = page.getByTestId('app-drawer');
  const menuButton = page.getByRole('button', { name: 'Open menu' });
  await expect(menuButton).toHaveAttribute('aria-expanded', 'false');
  await expect(drawer).toBeHidden();

  // The next stop after the menu button is in the page, not in the hidden menu.
  await menuButton.focus();
  await page.keyboard.press('Tab');
  expect(await focusIsIn(page, 'app-drawer')).toBe(false);

  await menuButton.click();
  await expect(page.getByRole('dialog', { name: 'Main menu' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close menu' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  expect(await focusIsIn(page, 'app-drawer')).toBe(true);

  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(menuButton).toBeFocused();
});

test('the account menu is entered, walked with the arrows and left with Escape', async ({ page }) => {
  await signInAndSettle(page, admin, PW, '/admin');
  await gotoSettled(page, '/admin/tags');
  const trigger = page.getByTestId('account-menu-button');
  await trigger.focus();
  await page.keyboard.press('Enter');
  const items = page.getByRole('menuitem');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press('End');
  await expect(items.last()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(items).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('a tab strip is one tab stop, and the arrows open its tabs', async ({ page }) => {
  await signInAndSettle(page, admin, PW, '/admin');
  await gotoSettled(page, '/admin/settings');
  const tabs = page.getByRole('tab');
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await tabs.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(1)).toBeFocused();
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.first()).toHaveAttribute('tabindex', '-1');
});

test('a refused field is marked invalid and described by its error', async ({ page }) => {
  await gotoSettled(page, '/auth/signin');
  const email = page.locator('input[type="email"], input[name="email"]');
  await expect(email).not.toHaveAttribute('aria-invalid', 'true');
  await email.fill('not-an-address');
  await page.locator('form', { has: page.locator('input[type="password"]') }).evaluate((f: HTMLFormElement) => { f.noValidate = true; });
  await page.fill('input[type="password"]', 'x');
  await page.locator('form', { has: page.locator('input[type="password"]') }).locator('button[type="submit"]').click();
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await expect(email).toHaveAccessibleDescription(/\S+/);
});

test('the toast stack is a live region before the first toast', async ({ page }) => {
  await gotoSettled(page, '/auth/signin');
  await expect(page.getByTestId('toast-stack')).toHaveAttribute('role', 'status');
  await expect(page.getByTestId('toast-stack')).toBeEmpty();
});
