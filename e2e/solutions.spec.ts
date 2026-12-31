import { test, expect } from '@playwright/test';
import { E2E_MARKETING_HOST } from './helpers/marketingHost';

// The solution pages (#4293): one page per job a buyer searches for, each in
// its own product only, in every language, with the figures of the price list.
test.use({ storageState: { cookies: [], origins: [] } });

const AS_MARKETING = { 'x-forwarded-host': E2E_MARKETING_HOST, 'x-forwarded-proto': 'https' };

test('a solution page has its own title, its FAQ as structured data and a way to start', async ({ page }) => {
  await page.goto('/solutions/internship-management');
  await expect(page).toHaveTitle(/^Internship management software/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Know where every intern stands');
  await expect(page.getByTestId('solution-cta')).toHaveAttribute('href', '/signup?solution=internship-management');
  await expect(page.getByTestId('solution-limit')).toBeVisible();

  const faq = page.getByTestId('solution-faq');
  await faq.locator('summary').first().click();
  // The figure comes from the price list; a placeholder never reaches the page.
  await expect(faq).toContainText('up to 25 active');
  await expect(page.getByTestId('solution-page')).not.toContainText(/\{\w+\}/);

  const blocks = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((r) => JSON.parse(r));
  const faqLd = blocks.find((b) => b['@type'] === 'FAQPage');
  expect(faqLd.mainEntity.length).toBe(await faq.locator('summary').count());
});

test('the German address answers in German and keeps its links there', async ({ page }) => {
  await page.goto('/de/solutions/internship-management');
  await expect(page).toHaveTitle(/^Praktikumsverwaltung/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/de\/solutions\/internship-management$/);
  await expect(page.locator('link[rel="alternate"][hreflang="tr"]')).toHaveAttribute('href', /\/tr\/solutions\/internship-management$/);
  await expect(page.getByTestId('solution-cta')).toHaveAttribute('href', '/de/signup?solution=internship-management');
  await expect(page.getByTestId('solution-more').getByRole('link').first()).toHaveAttribute('href', /^\/de\/solutions\//);
  await expect(page.getByTestId('public-footer').getByRole('link', { name: 'Praktikumsverwaltung' })).toBeVisible();

  const blocks = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((r) => JSON.parse(r));
  const crumbs = blocks.find((b) => b['@type'] === 'BreadcrumbList');
  // Home, the list of solutions, this page: the path as it is.
  expect(crumbs.itemListElement.map((i: { position: number; item: string }) => [i.position, new URL(i.item).pathname]))
    .toEqual([[1, '/de'], [2, '/de/solutions'], [3, '/de/solutions/internship-management']]);
});

test('/solutions lists the pages of its own product', async ({ page, request }) => {
  await page.goto('/de/solutions/universities');
  await page.getByTestId('solution-more').getByRole('link', { name: 'Alle Lösungen' }).click();
  const index = page.getByTestId('solutions-index');
  await expect(index.getByRole('heading', { level: 1 })).toHaveText('Was möchten Sie verwalten?');
  await expect(index.getByRole('link', { name: 'Praktikumsverwaltung' })).toHaveAttribute('href', '/de/solutions/internship-management');
  const marketing = await (await request.get('/solutions', { headers: AS_MARKETING })).text();
  expect(marketing).toContain('/solutions/sales-pipeline');
  expect(marketing).not.toContain('/solutions/universities');
  expect(await (await request.get('/sitemap.xml')).text()).toContain('/tr/solutions</loc>');
});

test('each product serves and lists its own solution pages only', async ({ request }) => {
  const status = async (path: string, headers = {}) => (await request.get(path, { headers })).status();
  expect(await status('/solutions/sales-pipeline')).toBe(404);
  expect(await status('/solutions/nope')).toBe(404);
  expect(await status('/solutions/sales-pipeline', AS_MARKETING)).toBe(200);
  expect(await status('/solutions/universities', AS_MARKETING)).toBe(404);

  const own = await (await request.get('/sitemap.xml')).text();
  expect(own).toContain('/tr/solutions/mentoring-software<');
  expect(own).not.toContain('/solutions/sales-pipeline');
  const marketing = await (await request.get('/llms.txt', { headers: AS_MARKETING })).text();
  expect(marketing).toContain('/solutions/spreadsheet-to-crm');
  expect(marketing).not.toContain('/solutions/universities');
});

test('the partner programme page shows its own screen, and loads no clip for it', async ({ browser }) => {
  const context = await browser.newContext({ extraHTTPHeaders: AS_MARKETING });
  const page = await context.newPage();
  await page.goto('/de/solutions/partner-programme');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ein Partnerprogramm, das aufgeht');
  const shot = page.getByRole('img', { name: /Übersicht des Partnerprogramms/ }).first();
  await shot.scrollIntoViewIfNeeded();
  await expect.poll(() => shot.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByTestId('solution-page').locator('video')).toHaveCount(0);
  await context.close();
});

test('the job placement page names the prices of the price list and links to the other solutions', async ({ page }) => {
  await page.goto('/solutions/job-placement');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('After the course, the job');
  await expect(page.getByTestId('solution-page')).not.toContainText(/\{\w+\}/);
  // The five other solutions, and the list of all.
  await expect(page.getByTestId('solution-more').getByRole('link')).toHaveCount(6);
});

test('the internship reports page shows the reports screen in the reader\'s language', async ({ page }) => {
  await page.goto('/de/solutions/internship-reports');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Jede Woche geschrieben, gelesen, abgelegt');
  await expect(page.getByTestId('solution-page')).not.toContainText(/\{\w+\}/);
  const shot = page.getByTestId('solution-page').locator('img').first();
  await expect(shot).toHaveAttribute('alt', /Wochenberichte/);
  expect((await page.request.get('/screenshots/reports-desktop-light-de.webp')).status()).toBe(200);
});

test('the page for a running programme says what moves over and what does not', async ({ page, request }) => {
  await page.goto('/solutions/move-your-programme');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Switch while the programme is running');
  await expect(page.getByTestId('solution-page')).not.toContainText(/\{\w+\}/);
  await expect(page.getByTestId('solution-limit')).toContainText('do not move over');
  await expect(page.getByTestId('solution-cta')).toHaveAttribute('href', '/signup?solution=move-your-programme');
  expect((await request.get('/solutions/move-your-programme', { headers: AS_MARKETING })).status()).toBe(404);
});
