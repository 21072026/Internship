import { test, expect } from '@playwright/test';

// #584/#587/#588: the /features catalogue and the landing cards share one data
// source. The landing keeps its exact featured strings (asserted elsewhere)
// and links to the catalogue from header, grid and footer.
test('features catalogue renders categorized entries and landing links to it', async ({ page }) => {
  await page.goto('/features');
  await expect(page.getByRole('heading', { name: 'Everything InternshipCRM can do' })).toBeVisible();
  // A featured landing string and a catalogue-only entry both render.
  await expect(page.getByText('Pipeline tracking', { exact: true })).toBeVisible();
  await expect(page.getByText('Built-in messaging', { exact: true })).toBeVisible();
  // Categories exist.
  await expect(page.getByTestId('feature-cat-collaboration')).toBeVisible();
  await expect(page.getByTestId('feature-cat-insights')).toBeVisible();

  // Landing links to the catalogue (grid CTA), and the cards still render.
  await page.goto('/');
  await expect(page.getByText('Pipeline tracking', { exact: true })).toBeVisible();
  await page.getByTestId('all-features-link').click();
  await page.waitForURL('**/features');
  await expect(page.getByRole('heading', { name: 'Everything InternshipCRM can do' })).toBeVisible();
});

// About a hundred cards: on a phone that was 27 000 pixels with no way in.
test('the catalogue names its groups first and leads to each of them', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/features');
  const nav = page.getByTestId('features-nav');
  const links = nav.getByRole('link');
  const count = await links.count();
  expect(count).toBeGreaterThan(3);
  for (let i = 0; i < count; i++) {
    const id = (await links.nth(i).getAttribute('href'))!.slice(1);
    const cards = await page.locator(`section[id="${id}"] .grid > div`).count();
    await expect(links.nth(i)).toHaveText(new RegExp(`\\(${cards}\\)$`));
  }
  await nav.locator('a[href="#trust"]').click();
  await expect(page.getByTestId('feature-cat-trust').getByRole('heading', { level: 2 })).toBeInViewport();
});
