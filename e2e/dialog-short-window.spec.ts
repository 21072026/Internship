import { test, expect } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { gotoSettled, signInAndSettle } from './helpers/auth';

test.afterAll(async () => {
  await prisma.$disconnect();
});

// A phone held sideways, and a laptop at 200 % zoom. The dialog was centred and
// cut at both ends, with nothing to scroll: its heading and its Save button were
// both out of reach.
test('in a short window a dialog scrolls to its own first and last line', async ({ page }) => {
  const email = uniqueEmail('short-window');
  await seedUser(email, 'ShortWindow1!', 'ADMIN', 'Short Window');
  try {
    await signInAndSettle(page, email, 'ShortWindow1!', '/admin');
    await page.setViewportSize({ width: 844, height: 340 });
    await gotoSettled(page, '/admin/mentorship');
    await page.getByRole('button', { name: 'Assign mentorship' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Assign mentorship' });
    await expect(dialog.getByRole('heading').first()).toBeInViewport({ ratio: 1 });
    const save = dialog.getByRole('button').last();
    await save.scrollIntoViewIfNeeded();
    await expect(save).toBeInViewport({ ratio: 1 });
    // The page behind did not move, and in a tall window nothing changes.
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await page.setViewportSize({ width: 1280, height: 800 });
    expect(await dialog.evaluate((el) => getComputedStyle(el).overflowY)).toBe('visible');
  } finally {
    await cleanupByEmail(email);
  }
});
