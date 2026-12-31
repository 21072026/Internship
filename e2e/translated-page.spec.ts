import { test, expect, type Page } from '@playwright/test';

// A visitor whose language we do not offer lets the browser translate the page.
// Chrome replaces each text node by <font><font>…</font></font>, React keeps the
// old node, and a mistyped password turned the whole page into an error screen.
async function translate(page: Page) {
  const count = await page.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];
    while (walker.nextNode()) {
      const text = walker.currentNode as Text;
      const parent = text.parentElement!;
      if (text.data.trim() && !parent.closest('script, style, noscript, textarea, option')) texts.push(text);
    }
    for (const text of texts) {
      const outer = document.createElement('font');
      const inner = document.createElement('font');
      inner.textContent = text.data;
      outer.appendChild(inner);
      text.replaceWith(outer);
    }
    return texts.length;
  });
  expect(count).toBeGreaterThan(5);
}

test('a wrong password on a translated sign-in page says so, and the page stays', async ({ page }) => {
  await page.goto('/auth/signin');
  await translate(page);
  await page.locator('input[type="email"]').fill('nobody@translated.example.test');
  await page.locator('input[type="password"]').fill('not-the-password');
  await page.locator('button[type="submit"]').first().click();
  // Refused: the form is still there, filled in, with the reason next to it.
  await expect(page.getByTestId('signin-error')).toBeVisible();
  await expect(page.locator('input[type="email"]')).toHaveValue('nobody@translated.example.test');
});

test('a node of ours in the wrong place still throws', async ({ page }) => {
  await page.goto('/auth/signin');
  const name = await page.evaluate(() => {
    try {
      document.body.removeChild(document.createElement('div'));
      return 'nothing';
    } catch (error) {
      return (error as DOMException).name;
    }
  });
  expect(name).toBe('NotFoundError');
});
