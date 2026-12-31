import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { gotoSettled, signInAndSettle } from './helpers/auth';

test.afterAll(async () => {
  await prisma.$disconnect();
});

// The floating report button sat on the chat's Send button on a phone: a tap on
// "Send" opened the report form. A chat does not scroll, so nothing freed it.
test('on a phone the report button leaves the Send button of a chat alone', async ({ page }) => {
  const email = uniqueEmail('chat-feedback');
  await seedUser(email, 'ChatFeedback1!', 'MENTEE', 'Chat Feedback');
  try {
    await page.setViewportSize({ width: 390, height: 664 });
    await signInAndSettle(page, email, 'ChatFeedback1!', '/portal');
    await gotoSettled(page, '/messages/support');

    const report = page.getByTestId('feedback-open');
    await expect(report).toHaveCount(1);
    await expect(report).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('messages-frame').locator('header').getByTestId('feedback-open')).toBeVisible();

    // A real click: Playwright refuses it when something lies on top.
    const text = `Hello from a phone ${Date.now()}`;
    await page.locator('main textarea').fill(text);
    await page.locator('main form button[type="submit"]').click();
    await expect(page.getByText(text)).toBeVisible();
    await expect(page.getByTestId('feedback-panel')).toHaveCount(0);

    // It still opens the report from its new place, and goes back to its corner.
    await report.click();
    await expect(page.getByTestId('feedback-panel')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByTestId('messages-back').click();
    await expect(page).toHaveURL(/\/messages$/);
    await expect(page.locator('header').getByTestId('feedback-open')).toHaveCount(0);
    await expect(report).toBeVisible();
  } finally {
    await cleanupByEmail(email);
  }
});

// It also lay on top of dialogs, where the bottom right corner is Save.
test('on a phone the report button stays under the menu and under a dialog', async ({ page }) => {
  const email = uniqueEmail('dialog-feedback');
  await seedUser(email, 'ChatFeedback1!', 'ADMIN', 'Dialog Feedback');
  const onTop = () =>
    page.getByTestId('feedback-open').evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    });
  try {
    await page.setViewportSize({ width: 390, height: 664 });
    await signInAndSettle(page, email, 'ChatFeedback1!', '/admin');
    await gotoSettled(page, '/admin/companies');
    await expect(page.getByTestId('feedback-open')).toBeVisible();
    expect(await onTop()).toBe(true);

    await page.locator('header button[aria-haspopup="dialog"][aria-expanded="false"]').first().click();
    await expect.poll(onTop).toBe(false);
    await page.keyboard.press('Escape');
    await expect.poll(onTop).toBe(true);

    await page.getByRole('button', { name: 'Add company' }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect.poll(onTop).toBe(false);
  } finally {
    await cleanupByEmail(email);
  }
});
