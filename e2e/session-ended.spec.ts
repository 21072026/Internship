import { test, expect, type Page } from '@playwright/test';
import { prisma, seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';

test.afterAll(async () => {
  await prisma.$disconnect();
});

const PW = 'SessionEnded123';

/** The reader comes back to the tab: next-auth reads the session again. */
const backToTab = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

// #4909: a page left open past the end of its session failed everywhere with "try
// again". It now says so, keeps the typed text, and signing in leads back here.
test('a page whose session ended says so and signing in leads back to it', async ({ page }) => {
  test.slow();
  const email = uniqueEmail('session-ended');
  await seedUser(email, PW, 'ADMIN', 'Session Ended');
  try {
    await signInAndSettle(page, email, PW, '/admin');
    await page.goto('/admin/candidates?q=nobody');
    const dialog = page.getByTestId('session-ended');
    await expect(dialog).toHaveCount(0);

    await page.context().clearCookies();
    await backToTab(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('role', 'alertdialog');

    // The page stays usable for copying a text that was not saved.
    await page.getByTestId('session-ended-stay').click();
    await expect(dialog).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe('/admin/candidates');

    await page.reload();
    await page.waitForURL((u) => u.pathname === '/auth/signin');
    expect(new URL(page.url()).searchParams.get('callbackUrl')).toBe('/admin/candidates?q=nobody');
  } finally {
    await cleanupByEmail(email);
  }
});

test('the sign-in button of the dialog leads to the sign-in page and back', async ({ page }) => {
  test.slow();
  const email = uniqueEmail('session-ended-back');
  await seedUser(email, PW, 'ADMIN', 'Session Ended Back');
  try {
    await signInAndSettle(page, email, PW, '/admin');
    await page.goto('/admin/candidates?q=nobody');
    await page.context().clearCookies();
    await backToTab(page);
    await page.getByTestId('session-ended-sign-in').click();
    await page.waitForURL((u) => u.pathname === '/auth/signin');
    await page.fill('input[type="email"], input[name="email"]', email);
    await page.fill('input[type="password"]', PW);
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => u.pathname === '/admin/candidates' && u.searchParams.get('q') === 'nobody');
  } finally {
    await cleanupByEmail(email);
  }
});

// next-auth reads a dropped connection as "signed out" and then stays there.
test('a dropped connection is not a sign-out', async ({ page }) => {
  test.slow();
  const email = uniqueEmail('session-offline');
  await seedUser(email, PW, 'MENTOR', 'Session Offline');
  try {
    await signInAndSettle(page, email, PW, '/mentor');
    let refused = 0;
    await page.route('**/api/auth/session', (route) => { refused += 1; return route.abort(); });
    await backToTab(page);
    // next-auth's own read, then ours.
    await expect.poll(() => refused).toBeGreaterThanOrEqual(2);
    await expect(page.getByTestId('session-ended')).toHaveCount(0);

    await page.unroute('**/api/auth/session');
    // Asked again by itself; the session is there, so next-auth reads it again.
    const ours = await page.waitForResponse((r) => r.url().includes('/api/auth/session') && r.ok());
    expect((await ours.json()).user.email).toBe(email);
    await page.waitForResponse((r) => r.url().includes('/api/auth/session') && r.ok());
    await expect(page.getByTestId('session-ended')).toHaveCount(0);
  } finally {
    await cleanupByEmail(email);
  }
});
