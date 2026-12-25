import { test, expect, type Page } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';

/**
 * "May we contact you?" remembers the person's own last answer (#4001): the
 * first form starts empty — a pre-ticked "yes" would not be a consent — and the
 * next one starts with what this person chose last time. Kept per account in
 * this browser, so the next person on the same browser starts empty again.
 */

const PW = 'FeedbackContact4001';
const first = uniqueEmail('fbc-first');
const second = uniqueEmail('fbc-second');

test.afterAll(async () => {
  for (const email of [first, second]) {
    await prisma.supportReport.deleteMany({ where: { user: { email } } }).catch(() => {});
    await cleanupByEmail(email);
  }
  await prisma.$disconnect();
});

async function openForm(page: Page) {
  await expect(page.getByTestId('feedback-open')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('feedback-open').click();
  const panel = page.getByTestId('feedback-panel');
  await expect(panel).toBeVisible({ timeout: 15_000 });
  return panel;
}

async function send(page: Page, text: string, contact: 'true' | 'false') {
  const panel = await openForm(page);
  await panel.getByTestId('feedback-description').fill(text);
  await panel.getByTestId(`feedback-contact-${contact}`).check();
  const sent = page.waitForResponse((r) => r.url().includes('/api/support/reports') && r.request().method() === 'POST');
  await panel.getByTestId('feedback-send').click();
  expect((await sent).status()).toBe(201);
  await expect(panel).toBeHidden();
}

test('the contact answer starts empty, then with the person\'s own last choice', async ({ page }) => {
  test.slow();
  await seedUser(first, PW, 'MENTEE', 'Contact First');
  await seedUser(second, PW, 'MENTEE', 'Contact Second');
  await signInAndSettle(page, first, PW, '/portal');

  // First time: nothing chosen for them.
  let panel = await openForm(page);
  await expect(panel.getByTestId('feedback-contact-true')).not.toBeChecked();
  await expect(panel.getByTestId('feedback-contact-false')).not.toBeChecked();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();

  // Sent with "yes": the next form starts with "yes", and it is still theirs to change.
  await send(page, 'First report', 'true');
  panel = await openForm(page);
  await expect(panel.getByTestId('feedback-contact-true')).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await send(page, 'Second report', 'false');
  panel = await openForm(page);
  await expect(panel.getByTestId('feedback-contact-false')).toBeChecked();
  await page.keyboard.press('Escape');

  // Another person on the same browser starts empty.
  await page.context().clearCookies();
  await signInAndSettle(page, second, PW, '/portal');
  panel = await openForm(page);
  await expect(panel.getByTestId('feedback-contact-true')).not.toBeChecked();
  await expect(panel.getByTestId('feedback-contact-false')).not.toBeChecked();
});
