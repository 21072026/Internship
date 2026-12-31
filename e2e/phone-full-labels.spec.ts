import { test, expect } from '@playwright/test';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

// A touch screen has no hover, so what is cut there with "…" cannot be read at all:
// the sentence of the consent banner and the names of the stages wrap instead.

const PASSWORD = 'PhoneLabels123';
// Nobody has answered the banner yet (the suite's default state has).
test.use({ viewport: { width: 360, height: 740 }, storageState: { cookies: [], origins: [] } });

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('on a phone the consent sentence and the stage names are whole, in German too', async ({ page }) => {
  const email = uniqueEmail('phone-labels');
  await seedUser(email, PASSWORD, 'ADMIN', 'Phone Admin');
  try {
    await page.goto('/auth/signin');
    await page.context().addCookies([{ name: 'locale', value: 'de', url: new URL('/', page.url()).href }]);
    await page.reload();
    const sentence = page.getByTestId('cookie-banner').getByText('Wir verwenden nur notwendige Cookies');
    await expect(sentence).toBeVisible();
    expect(await sentence.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);

    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname.startsWith('/admin'), { timeout: 20_000 });
    const stage = page.locator('main').getByText('490 · Praktikum abgeschlossen').first();
    await expect(stage).toBeVisible();
    expect(await stage.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  } finally {
    await cleanupByEmail(email);
  }
});
