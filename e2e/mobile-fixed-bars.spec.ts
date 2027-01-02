import { test, expect, type Locator, type Page } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { gotoSettled, signInAndSettle } from './helpers/auth';
import { GUIDANCE_AUTOSTART_KEY } from '../src/lib/tours';

/**
 * #935 — the cookie banner is `fixed bottom-0` and used to paint over the end of
 * the page. On an iPhone 13 (390×664) it filled 40% of the viewport and covered
 * the "Create Account" button, so the very first action in the product could not
 * be completed without dismissing the banner first.
 *
 * These are geometric assertions (bounding boxes), not screenshots: scroll to the
 * bottom of the document and nothing may still be underneath the banner.
 */

// The banner only shows for a first-time visitor; every other spec starts from
// the pre-consented storage state. The first-run tour stays off as it does there:
// it is a dialog too, so the banner steps aside for it as well (#5112).
test.use({
  storageState: {
    cookies: [],
    origins: [
      {
        origin: process.env.BASE_URL || 'http://localhost:3000',
        localStorage: [{ name: GUIDANCE_AUTOSTART_KEY, value: 'off' }],
      },
    ],
  },
});

const IPHONE_13 = { width: 390, height: 664 };

test.afterAll(async () => {
  await prisma.$disconnect();
});

async function scrollToBottom(page: Page) {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  // Let the scroll settle before measuring.
  await page.waitForTimeout(150);
}

/** Asserts `target` sits entirely above the cookie banner. */
async function expectClearOfBanner(page: Page, target: Locator) {
  const banner = page.getByTestId('cookie-banner');
  await expect(banner).toBeVisible();
  // Panels that load after the first paint make the page longer, so "the end" is
  // wherever it is once they are in: scroll there again until it holds.
  await expect(async () => {
    await scrollToBottom(page);
    const bannerBox = await banner.boundingBox();
    const targetBox = await target.boundingBox();
    expect(bannerBox, 'banner has a box').not.toBeNull();
    expect(targetBox, 'target has a box').not.toBeNull();
    // 1px of slack: the reserved inset is the rounded-up banner height, so the two
    // edges meet exactly when the page is scrolled all the way down.
    expect(targetBox!.y + targetBox!.height).toBeLessThanOrEqual(bannerBox!.y + 1);
  }).toPass({ timeout: 10_000 });
}

test('mobile: the cookie banner never covers the register CTA', async ({ page }) => {
  await page.setViewportSize(IPHONE_13);
  await page.context().clearCookies();
  await page.goto('/auth/register');

  const cta = page.getByRole('button', { name: /Create Account/i });
  await expectClearOfBanner(page, cta);

  // Proof it is genuinely usable: a real click is not intercepted by the banner
  // (Playwright fails the click if another element is on top of it).
  await cta.click();
  await expect(page).toHaveURL(/\/auth\/register/);
});

test('mobile: the cookie banner never covers the sign-in CTA', async ({ page }) => {
  await page.setViewportSize(IPHONE_13);
  await page.context().clearCookies();
  await page.goto('/auth/signin');

  await expectClearOfBanner(page, page.locator('button[type="submit"]'));
});

// Without scrolling: the button is what a first-time visitor came for.
test('mobile: sign-in is above the cookie banner on arrival, in every language', async ({ page }) => {
  await page.setViewportSize(IPHONE_13);
  for (const locale of ['en', 'tr', 'de']) {
    await page.goto('/auth/signin');
    await page.context().addCookies([{ name: 'locale', value: locale, url: new URL('/', page.url()).href }]);
    await page.reload();
    const banner = page.getByTestId('cookie-banner');
    await expect(banner).toBeVisible();
    // The card, not the see-through strip around it.
    const notice = (await banner.locator('> div').boundingBox())!;
    const button = (await page.locator('button[type="submit"]').boundingBox())!;
    expect(button.y + button.height, locale).toBeLessThanOrEqual(notice.y);
    // Refusing stays as easy as accepting: same row, a full touch target.
    for (const each of await banner.getByRole('button').all()) expect((await each.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
});

test('mobile: the cookie banner never covers the end of the portal page', async ({ page }) => {
  const email = uniqueEmail('fixedbar-mentee');
  await seedUser(email, 'MenteePass123', 'MENTEE', 'Fixed Bar Mentee');

  try {
    await page.setViewportSize(IPHONE_13);
    await page.context().clearCookies();
    await signInAndSettle(page, email, 'MenteePass123', '/portal');

    // No page-specific button here — assert the invariant instead: the whole
    // content area scrolls clear of the banner, so nothing on the page is buried.
    await expectClearOfBanner(page, page.locator('main#main-content'));
  } finally {
    await cleanupByEmail(email);
  }
});

// The banner is painted above every dialog; on a first visit it sat on the
// dialog's own Save button.
test('the cookie banner steps aside while a dialog is open and comes back after it', async ({ page }) => {
  const email = uniqueEmail('fixedbar-admin');
  await seedUser(email, 'AdminPass123', 'ADMIN', 'Fixed Bar Admin');
  try {
    await page.context().clearCookies();
    await signInAndSettle(page, email, 'AdminPass123', '/admin');
    await gotoSettled(page, '/admin/requisitions');
    const banner = page.getByTestId('cookie-banner');
    await expect(banner).toBeVisible();
    await page.getByTestId('admin-requisitions').getByRole('button', { name: /^Create requisition$/i }).first().click();
    const dialog = page.getByRole('dialog', { name: /requisition/i });
    await expect(dialog).toBeVisible();
    await expect(banner).toBeHidden();
    // Playwright fails this click if anything lies on top of the button.
    await dialog.locator('button[type="submit"]').click({ trial: true });
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(banner).toBeVisible();
  } finally {
    await cleanupByEmail(email);
  }
});

test('dismissing the banner leaves no leftover gap', async ({ page }) => {
  await page.setViewportSize(IPHONE_13);
  await page.context().clearCookies();
  await page.goto('/auth/register');

  const inset = () =>
    page.evaluate(() => getComputedStyle(document.body).paddingBottom);

  await expect(page.getByTestId('cookie-banner')).toBeVisible();
  expect(parseFloat(await inset())).toBeGreaterThan(0);

  await page.getByRole('button', { name: /Necessary only/i }).click();
  await expect(page.getByTestId('cookie-banner')).toHaveCount(0);
  await expect.poll(async () => parseFloat(await inset())).toBe(0);
});

// A browser font size of 24 px (150 %): the three choices stood in one row that
// could not break, and "Accept all" ran off the screen.
test('mobile: with a large font the cookie choices and the public pages stay inside the screen', async ({ page }) => {
  await page.setViewportSize(IPHONE_13);
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => document.documentElement.style.setProperty('font-size', '24px', 'important'));
  });
  for (const path of ['/', '/de/solutions', '/de/pricing', '/de/templates', '/de/career-tips']) {
    await page.goto(path);
    const banner = page.getByTestId('cookie-banner');
    await expect(banner).toBeVisible();
    for (const choice of await banner.getByRole('button').all()) await expect(choice, path).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(IPHONE_13.width);
  }
});
