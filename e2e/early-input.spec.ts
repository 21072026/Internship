import { test, expect, type Page } from '@playwright/test';

// What a visitor does to a form before the page's code has arrived is kept
// (src/lib/earlyInput.ts). The bundles are held back here, which is what a slow
// connection looks like: the server's form is there and can be filled.

test.use({ serviceWorkers: 'block' });

/** Opens the page without its bundles; the returned function lets them through. */
async function openWithoutCode(page: Page, path: string) {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/_next/static/chunks/**', async (route) => { await held; await route.continue().catch(() => {}); });
  await page.goto(path, { waitUntil: 'commit' });
  return release;
}

test('the address typed early is the one "forgot password" sends', async ({ page }) => {
  let sent: unknown = null;
  await page.route('**/api/auth/forgot', (route) => { sent = route.request().postDataJSON(); return route.fulfill({ json: { ok: true } }); });
  const release = await openWithoutCode(page, '/auth/forgot');
  const email = page.locator('form input[type="email"]');
  await email.pressSequentially('early@example.test');
  // Sent early as well: it used to reload the page.
  await email.press('Enter');
  expect(sent).toBeNull();
  release();
  await expect(page.getByTestId('mail-sent-note')).toContainText('early@example.test');
  expect(sent).toMatchObject({ email: 'early@example.test' });
});

test('a demo request filled early keeps every field when the next one is typed', async ({ page }) => {
  const release = await openWithoutCode(page, '/for-companies');
  const form = page.getByTestId('company-inquiry-form');
  await form.locator('#company').pressSequentially('Acme Sales');
  await form.locator('#work-email').pressSequentially('buyer@example.test');
  const choice = form.locator('select').first();
  await choice.selectOption({ index: 1 });
  const chosen = await choice.inputValue();
  await form.locator('input[type="checkbox"]').first().check();
  release();
  await expect.poll(() => form.evaluate((f) => Object.keys(f).some((k) => k.startsWith('__reactProps$')))).toBe(true);
  await page.waitForTimeout(500);
  // Every keystroke renders the form from its state again.
  await form.locator('#your-name').pressSequentially('Buyer');
  await expect(form.locator('#company')).toHaveValue('Acme Sales');
  await expect(form.locator('#work-email')).toHaveValue('buyer@example.test');
  await expect(choice).toHaveValue(chosen);
  await expect(form.locator('input[type="checkbox"]').first()).toBeChecked();
  await expect(form.locator('#your-name')).toHaveValue('Buyer');
});

test('the menu a phone opens early opens when the code is there', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const release = await openWithoutCode(page, '/features');
  const menu = page.locator('header button[aria-expanded]').last();
  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  release();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await page.waitForTimeout(500);
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
});

test('a request filled and sent early is not taken for a robot', async ({ page }) => {
  let sent: { elapsedMs?: number; companyName?: string } | null = null;
  await page.route('**/api/company-inquiry', (route) => { sent = route.request().postDataJSON(); return route.fulfill({ json: { ok: true } }); });
  const release = await openWithoutCode(page, '/for-companies');
  const form = page.getByTestId('company-inquiry-form');
  await form.locator('#company').fill('Acme Sales');
  await form.locator('#your-name').fill('Buyer');
  await form.locator('#work-email').fill('buyer@example.test');
  await form.getByTestId('inquiry-consent').check();
  // The time a person takes; the server drops what is sent within three seconds.
  await page.waitForTimeout(3200);
  await form.locator('button[type="submit"]').click();
  release();
  await expect.poll(() => sent?.companyName).toBe('Acme Sales');
  expect(sent!.elapsedMs).toBeGreaterThanOrEqual(3000);
});
