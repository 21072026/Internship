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
