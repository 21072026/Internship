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
