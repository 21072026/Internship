import { expect, test } from '@playwright/test';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';
import { gotoSettled, signInAndSettle } from './helpers/auth';

// The tabbed settings screen (#4138): one form spread over several tabs.

const PW = 'AdminPass123';
let email: string;
let before: Record<string, string>;

test.beforeEach(async ({ page }) => {
  email = uniqueEmail('settings-tabs');
  await seedUser(email, PW, 'ADMIN', 'Settings Tabs Admin');
  await signInAndSettle(page, email, PW, '/admin');
  before = (await (await page.request.get('/api/admin/settings')).json()).settings;
});

test.afterEach(async ({ page }) => {
  const { aiMonthlyQuota, boardWipLimit } = before;
  await page.request.put('/api/admin/settings', { data: { aiMonthlyQuota, boardWipLimit } }).catch(() => {});
  await cleanupByEmail(email);
  await prisma.$disconnect();
});

test('one save stores the changes made on two tabs, and the URL names the tab', async ({ page }) => {
  await gotoSettled(page, '/admin/settings');
  await expect(page.getByTestId('settings-form')).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
  await page.getByTestId('ai-monthly-quota').fill('311');
  await page.getByTestId('settings-tab-pipeline').click();
  await expect(page).toHaveURL(/\/admin\/settings\?tab=pipeline$/);
  await expect(page.getByTestId('ai-monthly-quota')).toBeHidden();
  await page.getByTestId('board-wip-limit').fill('23');
  await page.getByTestId('settings-form').locator('button[type="submit"]').click();
  await expect
    .poll(async () => {
      const { settings } = await (await page.request.get('/api/admin/settings')).json();
      return [settings.aiMonthlyQuota, settings.boardWipLimit];
    })
    .toEqual(['311', '23']);

  // A reload stays on the tab.
  await page.reload();
  await expect(page.getByTestId('settings-tab-pipeline')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('board-wip-limit')).toBeVisible();
});

test('an invalid value on another tab opens that tab instead of dropping the save', async ({ page }) => {
  await gotoSettled(page, '/admin/settings?tab=security');
  await expect(page.getByTestId('settings-form')).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
  // Below the field's own minimum: the browser refuses it.
  await page.getByTestId('password-min-length').fill('3');
  await page.getByTestId('settings-tab-general').click();
  await page.getByTestId('settings-form').locator('button[type="submit"]').click();
  await expect(page.getByTestId('settings-tab-security')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('password-min-length')).toBeFocused();

  // An emptied number is refused by the form's own check.
  await page.getByTestId('password-min-length').fill('8');
  await page.getByTestId('settings-tab-general').click();
  await page.getByTestId('ai-monthly-quota').fill('');
  await page.getByTestId('settings-tab-security').click();
  await page.getByTestId('settings-form').locator('button[type="submit"]').click();
  await expect(page.getByTestId('settings-tab-general')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('ai-monthly-quota')).toBeVisible();
});

test('an old anchor link opens the right tab', async ({ page }) => {
  await gotoSettled(page, '/admin/settings#email');
  await expect(page.getByTestId('settings-tab-email')).toHaveAttribute('aria-selected', 'true');
});

test('a setting is found by its name on any tab and gets the focus', async ({ page }) => {
  await gotoSettled(page, '/admin/settings');
  await expect(page.getByTestId('settings-form')).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
  const find = page.getByTestId('settings-find');
  const results = page.getByTestId('settings-find-results');

  // A field on another tab.
  await find.fill('two-factor');
  await results.getByRole('button').filter({ hasText: 'Security & accounts' }).first().click();
  await expect(page).toHaveURL(/\?tab=security$/);
  await expect(page.locator('#require-2fa')).toBeFocused();
  await expect(find).toHaveValue('');

  // A card on a tab nobody has opened yet.
  await find.fill('evaluation schedule');
  await expect(results).toContainText('Evaluation & offers');
  await find.press('Enter');
  await expect(page.getByTestId('settings-tab-evaluation')).toHaveAttribute('aria-selected', 'true');

  await find.fill('zzqx');
  await expect(page.getByTestId('settings-find-none')).toBeVisible();
});

test('the command palette hands a word over to the settings search', async ({ page }) => {
  await gotoSettled(page, '/admin/tags');
  await expect(page.locator('html')).toHaveAttribute('data-shortcuts', 'ready');
  await page.keyboard.press('Control+k');
  await page.getByTestId('command-palette-input').fill('two-factor');
  await page.getByTestId('command-palette-option-find-setting').click();
  await expect(page).toHaveURL(/\/admin\/settings\?find=two-factor$/);
  await expect(page.getByTestId('settings-find')).toHaveValue('two-factor');
  await page.getByTestId('settings-find-results').getByRole('button').filter({ hasText: 'Security & accounts' }).first().click();
  await expect(page.locator('#require-2fa')).toBeFocused();
  await expect(page).toHaveURL(/\/admin\/settings\?tab=security$/);
});
