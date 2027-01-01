import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import * as XLSX from 'xlsx';
import { E2E_MARKETING_HOST } from './helpers/marketingHost';

// The free templates (/templates): a printable sheet per page, no account.
test.use({ storageState: { cookies: [], origins: [] } });

test('the templates are listed, open in the reader\'s language and lead to the product', async ({ page, request }) => {
  await page.goto('/de/templates');
  await page.getByTestId('templates-index').getByRole('link', { name: 'Wochenbericht Praktikum' }).click();
  await expect(page).toHaveURL(/\/de\/templates\/weekly-internship-report$/);
  const sheet = page.getByTestId('template-sheet');
  await expect(sheet.getByRole('rowheader', { name: 'Mittwoch' })).toBeVisible();
  await expect(page.locator('link[rel="alternate"][hreflang="tr"]')).toHaveAttribute('href', /\/tr\/templates\/weekly-internship-report$/);
  await page.getByTestId('template-online').getByRole('link', { name: 'So funktioniert es online' }).click();
  await expect(page).toHaveURL(/\/de\/solutions\/internship-reports$/);
  expect(await (await request.get('/sitemap.xml')).text()).toContain('/tr/templates/internship-evaluation</loc>');
});

test('every template is one link away from the page on its subject', async ({ page }) => {
  await page.goto('/de/solutions/internship-management');
  const links = page.getByTestId('solution-templates').getByRole('link');
  await expect(links.filter({ hasText: 'Praktikumszeugnis' })).toHaveAttribute('href', '/de/templates/internship-reference-letter');
  await expect(links.filter({ hasText: 'Einarbeitungsplan' })).toBeVisible();
  await page.goto('/tr/solutions/universities');
  await page.getByTestId('solution-templates').getByRole('link', { name: 'Staj belgesi' }).click();
  await expect(page).toHaveURL(/\/tr\/templates\/internship-confirmation$/);
  await page.goto('/career-tips/first-week-internship');
  await expect(page.getByTestId('career-tip-templates').getByRole('link')).toHaveCount(2);
});

test('a template prints as the sheet alone, on one page, and copies with its tables', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  for (const slug of ['weekly-internship-report', 'internship-evaluation', 'mentoring-agreement', 'mentoring-session-guide', 'internship-agreement-checklist', 'internship-onboarding-plan', 'internship-confirmation', 'internship-reference-letter']) {
    await page.goto(`/de/templates/${slug}`);
    await page.emulateMedia({ media: 'print' });
    await expect(page.getByTestId('template-sheet')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toBeHidden();
    await expect(page.getByRole('contentinfo')).toBeHidden();
    const pdf = (await page.pdf({ format: 'A4', preferCSSPageSize: true })).toString('latin1');
    expect(pdf.match(/\/Type\s*\/Page\b/g), slug).toHaveLength(1);
    await page.emulateMedia({ media: null });
  }
  await page.goto('/templates/internship-evaluation');
  await page.getByTestId('template-copy').click();
  await expect(page.getByText('Copied. Paste it into your document.')).toBeVisible();
  const html = await page.evaluate(async () => (await (await navigator.clipboard.read())[0].getType('text/html')).text());
  expect(html).toContain('<table');
  expect(html).toContain('Reliability');
});

test('the sheets fit a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  for (const slug of ['mentoring-session-guide', 'internship-agreement-checklist', 'internship-onboarding-plan', 'internship-confirmation', 'internship-reference-letter']) {
    await page.goto(`/de/templates/${slug}`);
    await page.getByTestId('template-sheet').evaluate((el) => { el.style.letterSpacing = '0.06em'; });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), slug).toBeLessThanOrEqual(320);
  }
});

test('each product serves its own templates', async ({ request }) => {
  const headers = { 'x-forwarded-host': E2E_MARKETING_HOST, 'x-forwarded-proto': 'https' };
  expect((await request.get('/templates', { headers })).status()).toBe(404);
  expect((await request.get('/templates/mentoring-agreement', { headers })).status()).toBe(404);
  expect((await request.get('/templates/intern-tracker', { headers })).status()).toBe(404);
  expect((await request.get('/templates/sales-lead-list')).status()).toBe(404);
  expect((await request.get('/templates/nope')).status()).toBe(404);
  expect(await (await request.get('/sitemap.xml', { headers })).text()).toContain('/de/templates/sales-lead-list</loc>');
});

test('the intern tracker is an Excel file with the import\'s own column names, and fits a phone', async ({ page }) => {
  await page.goto('/tr/templates/intern-tracker');
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('template-download').click()]);
  expect(file.suggestedFilename()).toBe('stajyer-takip-listesi.xlsx');
  const book = XLSX.read(readFileSync(await file.path()));
  const rows = XLSX.utils.sheet_to_json<string[]>(book.Sheets[book.SheetNames[0]], { header: 1 });
  expect(rows).toHaveLength(1);
  expect(rows[0].slice(0, 6)).toEqual(['Ad soyad', 'E-posta', 'Telefon', 'Üniversite', 'Bölüm', 'Staj yeri']);
  await page.setViewportSize({ width: 320, height: 700 });
  await page.getByTestId('template-sheet').evaluate((el) => { el.style.letterSpacing = '0.1em'; });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test('the marketing product gives its lead list away as an Excel file', async ({ browser }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-host': E2E_MARKETING_HOST, 'x-forwarded-proto': 'https' } });
  const page = await context.newPage();
  await page.goto('/de/templates/sales-lead-list');
  await expect(page.getByTestId('template-sheet').getByRole('rowheader', { name: 'Wiedervorlage am' })).toBeVisible();
  await expect(page.getByTestId('template-online').getByRole('link', { name: 'So funktioniert es online' })).toHaveAttribute('href', '/de/solutions/spreadsheet-to-crm');
  // Every link below the sheet opens on this host.
  const hrefs = await page.getByTestId('template-online').getByRole('link').evaluateAll((links) => links.map((a) => a.getAttribute('href')!));
  expect(hrefs).toContain('/de/templates/first-sales-call-guide');
  for (const href of hrefs) expect((await context.request.get(href)).status(), href).toBe(200);
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('template-download').click()]);
  expect(file.suggestedFilename()).toBe('leadliste.xlsx');
  const book = XLSX.read(readFileSync(await file.path()));
  const [head] = XLSX.utils.sheet_to_json<string[]>(book.Sheets[book.SheetNames[0]], { header: 1 });
  expect(head).toHaveLength(12);
  expect(head).toContain('Ansprechperson');
  // The long words must wrap, in whatever font the phone has: a wider one pushed the table past the edge.
  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByTestId('template-sheet').evaluate((el) => { el.style.letterSpacing = '0.1em'; });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await context.close();
});
