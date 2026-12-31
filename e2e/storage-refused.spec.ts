import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';

const EMAIL = process.env.ADMIN_EMAIL ?? 'admin@example.com';
const PASSWORD = process.env.ADMIN_PASSWORD ?? 'ChangeMe123!';

// A browser set to refuse site data throws on the mere mention of localStorage.
// The calendar of every role answered that with the error screen.
test('the calendar opens in a browser that refuses storage', async ({ page }) => {
  await page.addInitScript(() => {
    for (const name of ['localStorage', 'sessionStorage']) {
      Object.defineProperty(window, name, {
        get() {
          throw new DOMException('denied', 'SecurityError');
        },
      });
    }
  });
  await signInAndSettle(page, EMAIL, PASSWORD, '/admin');
  await page.goto('/admin/calendar');
  await expect(page.getByTestId('calendar-view-switcher')).toBeVisible();
});

// The web view inside another app has no clipboard API, or refuses it. The copy
// buttons did nothing there and said nothing.
test('a copy button works in a browser without the clipboard API', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
  });
  await page.route('**/api/account/ics-feed', (route) => route.fulfill({ json: { token: 'copied-by-the-old-way' } }));
  await signInAndSettle(page, EMAIL, PASSWORD, '/admin');
  await page.goto('/admin/calendar');
  const card = page.getByTestId('ics-feed-card');
  const copy = card.locator('button').first();
  const before = await copy.innerText();
  await copy.click();
  await expect(copy).not.toHaveText(before);
  // The button keeps the focus, and what was copied is the address.
  await expect(copy).toBeFocused();
  await page.evaluate(() => {
    const field = document.createElement('textarea');
    field.id = 'paste-here';
    document.body.prepend(field);
    field.focus();
  });
  await page.keyboard.press('ControlOrMeta+V');
  await expect(page.locator('#paste-here')).toHaveValue(/\/api\/calendar\/feed\/copied-by-the-old-way$/);
});
