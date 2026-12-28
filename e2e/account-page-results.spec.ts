import { test, expect, type Page } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle, gotoSettled } from './helpers/auth';
import { totp } from '../src/lib/totp';

// The account page says what happened, where the reader is (#4206): a failed
// read is never "2FA is off" or "no devices", a save's result is in view, and
// two-factor sign-in is set up by scanning a code.

const PASSWORD = 'AccountResult123!';
const email = uniqueEmail('account-results');
let userId = '';

test.beforeAll(async () => {
  userId = (await seedUser(email, PASSWORD, 'MENTEE', 'Account Results')).id;
});
test.afterAll(async () => {
  await cleanupByEmail(email);
  await prisma.$disconnect();
});

/** The toast on screen, not the screen-reader copy of its sentence. */
const toastOf = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text }).filter({ has: page.locator('svg') });

const open = async (page: Page) => {
  await signInAndSettle(page, email, PASSWORD, '/portal');
};

test('two-factor sign-in: scan, confirm; setup never switches a live factor off', async ({ page }) => {
  await open(page);
  // An unanswered read is neither on nor off.
  await page.route('**/api/account/2fa', (route) => route.fulfill({ status: 500, json: {} }));
  await gotoSettled(page, '/account');
  const card = page.getByTestId('two-factor-card');
  await expect(card.getByTestId('two-factor-load-error')).toBeVisible();
  await expect(card.getByRole('button', { name: /enable/i })).toHaveCount(0);
  await page.unroute('**/api/account/2fa');
  await card.getByTestId('two-factor-load-error-retry').click();

  await card.getByRole('button', { name: /enable/i }).click();
  const qr = card.getByTestId('two-factor-qr');
  await expect(qr).toBeVisible();
  expect(await qr.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(100);
  const secret = (await card.getByTestId('two-factor-secret').innerText()).trim();
  await expect(card.getByTestId('two-factor-app-link')).toHaveAttribute('href', new RegExp(`^otpauth://totp/.*secret=${secret}`));
  await card.getByLabel('Authenticator code').fill(totp(secret));
  await card.getByLabel('Authenticator code').press('Enter');
  await expect(card.getByTestId('recovery-codes-list')).toBeVisible();

  const before = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { twoFactorEnabled: true, twoFactorSecret: true } });
  expect(before.twoFactorEnabled).toBe(true);
  const again = await page.request.post('/api/account/2fa', { data: { action: 'setup' } });
  expect(again.status()).toBe(409);
  expect((await again.json()).code).toBe('two_factor_on');
  expect(await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { twoFactorEnabled: true, twoFactorSecret: true } })).toEqual(before);

  await prisma.user.update({ where: { id: userId }, data: { twoFactorEnabled: false, twoFactorSecret: null } });
});

test('the result of a save is in view, a failed one is taken back and named', async ({ page }) => {
  await open(page);
  await page.route('**/api/account/devices', (route) => route.abort());
  await gotoSettled(page, '/account');
  await expect(page.getByTestId('trusted-devices-error')).toBeVisible();
  await expect(page.getByTestId('no-trusted-devices')).toHaveCount(0);

  const room = page.getByTestId('personal-room-card');
  const input = room.getByTestId('personal-room-input');
  await input.fill('https://zoom.us/my/somebody');
  await page.route('**/api/profile', (route) => (route.request().method() === 'PUT' ? route.abort() : route.continue()));
  await room.getByTestId('personal-room-save').click();
  // A dropped connection is not a bad link, and the sentence is where the reader is.
  await expect(toastOf(page, 'No connection.')).toBeInViewport();
  await expect(page.getByTestId('meet-link-refusal')).toHaveCount(0);
  await expect(input).toHaveValue('https://zoom.us/my/somebody');
  await page.unroute('**/api/profile');
  await room.getByTestId('personal-room-save').click();
  await expect(room.getByTestId('personal-room-saved')).toBeVisible();
});

test('"mark all as read" that did not go through is taken back; a failed list offers a retry', async ({ page }) => {
  await prisma.notification.create({ data: { userId, type: 'announcement', text: 'Unread and staying so' } });
  await open(page);
  const list = (url: URL) => url.pathname === '/api/notifications' && url.searchParams.has('pageSize');
  await page.route(list, (route) => route.abort());
  await gotoSettled(page, '/notifications');
  await expect(page.getByTestId('notifications-load-error')).toBeVisible();
  await page.unroute(list);
  await page.getByTestId('notifications-load-error-retry').click();
  const row = page.getByTestId('notifications-list').getByText('Unread and staying so');
  await expect(row).toHaveClass(/font-medium/);

  await page.route('**/api/notifications', (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()));
  await page.getByRole('button', { name: 'Mark all as read' }).click();
  await expect(toastOf(page, 'No connection.')).toBeVisible();
  await expect(row).toHaveClass(/font-medium/);
  await page.unroute('**/api/notifications');
  await page.getByRole('button', { name: 'Mark all as read' }).click();
  await expect(row).not.toHaveClass(/font-medium/);
  await expect.poll(() => prisma.notification.count({ where: { userId, read: false, text: 'Unread and staying so' } })).toBe(0);
});
