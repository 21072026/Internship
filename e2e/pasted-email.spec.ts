import { test, expect } from '@playwright/test';

// Copied from a mail header or a chat, an address brings a name or an invisible character; the browser refused it.
test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

test('a pasted address arrives without what was copied with it', async ({ page }) => {
  for (const [path, selector] of [['/for-companies', '#work-email'], ['/auth/signin', 'input[type="email"]']]) {
    await page.goto(path);
    const field = page.locator(selector).first();
    for (const copied of ['Jane Doe <jane@acme.example>', '\u200bjane@acme.example', 'mailto:jane@acme.example']) {
      await page.evaluate((text) => navigator.clipboard.writeText(text), copied);
      await field.focus();
      // Over the address of the round before: the selection is replaced, not added to.
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.press('ControlOrMeta+V');
      await expect(field).toHaveValue('jane@acme.example');
    }
  }
});
