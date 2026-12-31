import { expect, type Page } from '@playwright/test';

/**
 * Opens the "new …" form above an admin list (`NewItemCard`). It is open by
 * itself while the list is empty, which depends on what other specs left there.
 */
export async function openNewItem(page: Page, name = 'new-item'): Promise<void> {
  const form = page.getByTestId(`${name}-form`);
  await expect(async () => {
    if (!(await form.isVisible())) await page.getByTestId(`${name}-open`).click({ timeout: 2_000 });
    await expect(form).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}
