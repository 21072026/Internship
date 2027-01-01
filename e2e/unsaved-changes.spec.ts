import { test, expect } from '@playwright/test';
import { signInAndSettle } from './helpers/auth';
import { cleanupByEmail, prisma, seedUser, uniqueEmail } from './helpers/db';

const PASSWORD = 'UnsavedChanges123!';

// #4521: an admin editor with unsaved edits asks before a link leads away.
test('leaving an editor with unsaved changes asks first', async ({ page }) => {
  const email = uniqueEmail('unsaved');
  try {
    const org = await prisma.organization.findFirstOrThrow({ where: { slug: 'default' } });
    await seedUser(email, PASSWORD, 'ADMIN', 'Unsaved Admin', org.id);
    await signInAndSettle(page, email, PASSWORD, '/admin');
    const main = page.locator('main');
    const elsewhere = page.locator('a[href="/admin/candidates"]').first();
    const dialog = page.getByRole('dialog');

    await page.goto('/admin/settings');
    const field = main.getByTestId('settings-form').locator('input[type="email"]').first();
    await expect(field).toBeEnabled();
    const stored = await field.inputValue();

    // Staying keeps the edit.
    await field.fill('typed@demo.example.com');
    await elsewhere.click();
    await expect(dialog).toContainText('unsaved changes');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe('/admin/settings');
    await expect(field).toHaveValue('typed@demo.example.com');

    // Leaving anyway drops the edit.
    await page.goto('/admin/settings');
    await expect(field).toBeEnabled();
    await field.fill('typed@demo.example.com');
    await elsewhere.click();
    await page.getByTestId('confirm-dialog-confirm').click();
    await page.waitForURL('**/admin/candidates**');

    await page.goto('/admin/settings');
    await expect(field).toHaveValue(stored);
    await field.fill('typed@demo.example.com');
    await field.fill(stored);
    await elsewhere.click();
    await page.waitForURL('**/admin/candidates**');

    // A composer: empty has nothing to lose, typed text does, and an opened draft starts clean.
    await page.goto('/admin/announcements');
    await main.locator('textarea').first().fill('A half-written announcement');
    await elsewhere.click();
    await expect(dialog).toContainText('unsaved changes');
    await page.getByTestId('confirm-dialog-confirm').click();
    await page.waitForURL('**/admin/candidates**');

    await page.goto('/admin/automations');
    await page.getByTestId('automation-new').click();
    await expect(page.getByTestId('automation-name')).toBeVisible();
    await elsewhere.click();
    await page.waitForURL('**/admin/candidates**');
  } finally {
    await cleanupByEmail(email);
  }
});

// #4521: the backdrop closes an untouched dialog, never one with typed text in it.
test('a click beside a dialog does not throw typed text away', async ({ page }) => {
  const email = uniqueEmail('backdrop');
  try {
    const org = await prisma.organization.findFirstOrThrow({ where: { slug: 'default' } });
    await seedUser(email, PASSWORD, 'ADMIN', 'Backdrop Admin', org.id);
    await signInAndSettle(page, email, PASSWORD, '/admin');
    await page.goto('/admin/tags');
    const panel = page.getByTestId('feedback-panel');
    const description = page.getByTestId('feedback-description');
    const beside = { x: 40, y: 400 };

    await page.getByTestId('feedback-open').click();
    await expect(panel).toBeVisible();
    await page.mouse.click(beside.x, beside.y);
    await expect(panel).toHaveCount(0);

    // Selecting inside and letting go outside is not a click on the backdrop.
    await page.getByTestId('feedback-open').click();
    const box = (await description.boundingBox())!;
    await page.mouse.move(box.x + 30, box.y + 20);
    await page.mouse.down();
    await page.mouse.move(beside.x, beside.y, { steps: 4 });
    await page.mouse.up();
    await expect(panel).toBeVisible();

    await description.fill('Half a report');
    await page.mouse.click(beside.x, beside.y);
    await expect(description).toHaveValue('Half a report');
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
  } finally {
    await cleanupByEmail(email);
  }
});

test('the profile and the notification templates ask too, and a page nobody touched does not', async ({ page }) => {
  const email = uniqueEmail('unsaved-more');
  try {
    await seedUser(email, PASSWORD, 'MENTOR', 'Unsaved Mentor');
    await signInAndSettle(page, email, PASSWORD, '/mentor');
    const dialog = page.getByRole('dialog');
    const elsewhere = page.locator('a[href="/mentor/mentees"]').first();
    const bio = page.locator('textarea[name="bio"]');

    await page.goto('/mentor/profile');
    await expect(bio).toBeVisible();
    await elsewhere.click();
    await page.waitForURL('**/mentor/mentees**');

    await page.goto('/mentor/profile');
    await bio.fill('Typed and not saved');
    await elsewhere.click();
    await expect(dialog).toContainText('unsaved changes');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    // Saved: nothing left to ask about.
    await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/profile') && r.request().method() === 'PUT' && r.ok()),
      page.locator('main form button[type="submit"]').first().click(),
    ]);
    await expect(page.locator('main form button[type="submit"]').first()).toBeEnabled();
    await elsewhere.click();
    await page.waitForURL('**/mentor/mentees**');

    await prisma.user.updateMany({ where: { email }, data: { role: 'ADMIN' } });
    await page.context().clearCookies();
    await signInAndSettle(page, email, PASSWORD, '/admin');
    await page.goto('/admin/notification-templates');
    const events = page.getByTestId('templates-list').getByRole('button');
    await events.nth(0).click();
    const body = page.locator('main textarea').first();
    const stored = await body.inputValue();
    await body.fill(`${stored} typed`);
    await events.nth(1).click();
    await expect(dialog).toContainText('not saved');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(body).toHaveValue(`${stored} typed`);
    await events.nth(1).click();
    await page.getByTestId('confirm-dialog-confirm').click();
    await expect(body).not.toHaveValue(`${stored} typed`);
  } finally {
    await cleanupByEmail(email);
  }
});

test('a half-written note asks before the page is left, a saved one does not', async ({ page }) => {
  const email = uniqueEmail('unsaved-note');
  try {
    await seedUser(email, PASSWORD, 'MENTEE', 'Unsaved Note');
    await signInAndSettle(page, email, PASSWORD, '/portal');
    await page.goto('/portal/notes');
    const dialog = page.getByRole('dialog');
    const form = page.locator('main form').filter({ has: page.getByTestId('note-category-picker') });
    const elsewhere = page.locator('aside a[href="/portal"]').first();
    await form.locator('textarea').fill('Typed and not saved');
    await elsewhere.click();
    await expect(dialog).toContainText('unsaved changes');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(form.locator('textarea')).toHaveValue('Typed and not saved');
    await form.locator('button[type="submit"]').click();
    await expect(form.locator('textarea')).toHaveValue('');
    await elsewhere.click();
    await page.waitForURL((url) => url.pathname === '/portal');
  } finally {
    await cleanupByEmail(email);
  }
});
