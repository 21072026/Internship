import { test, expect } from '@playwright/test';

// A buyer files /trust or /pricing with the purchase: on paper the page keeps its
// title, and a table that scrolls on a screen shows its last column.
test('the trust centre prints with its title and every table column', async ({ page }) => {
  await page.goto('/trust');
  // The width of an A4 sheet inside the page margins.
  await page.setViewportSize({ width: 703, height: 1000 });
  await page.emulateMedia({ media: 'print' });

  await expect(page.locator('main h1')).toBeVisible();
  // The site's own bar is not part of the document.
  await expect(page.locator('header').first()).toBeHidden();

  const table = page.getByTestId('subprocessor-table');
  await expect(table).toBeVisible();
  const box = (await table.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(703);
});

test('a plan card on the pricing page is not cut in two by a page break', async ({ page }) => {
  await page.goto('/pricing');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('main h1')).toBeVisible();
  const breaks = await page
    .locator('main .rounded-2xl')
    .evaluateAll((els) => els.map((el) => getComputedStyle(el).breakInside));
  expect(breaks.length).toBeGreaterThan(0);
  expect(new Set(breaks)).toEqual(new Set(['avoid']));
});

test('a page read in dark mode prints dark on white and is dark again afterwards', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/trust');
  const html = page.locator('html');
  await expect(html).toHaveClass(/\bdark\b/);

  // What the browser does on Ctrl+P: the class and the title's colour as the
  // print sees them, read while the sheet is being laid out.
  const lightness = () =>
    page.locator('main h1').evaluate((el) => {
      const [r, g, b] = getComputedStyle(el).color.match(/[\d.]+/g)!.map(Number);
      return (r + g + b) / 3;
    });
  expect(await lightness()).toBeGreaterThan(180);
  await page.emulateMedia({ colorScheme: 'dark', media: 'print' });
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  await expect(html).not.toHaveClass(/\bdark\b/);
  expect(await lightness()).toBeLessThan(80);

  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await page.emulateMedia({ colorScheme: 'dark', media: 'screen' });
  await expect(html).toHaveClass(/\bdark\b/);
});
