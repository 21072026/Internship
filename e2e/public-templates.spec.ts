import { test, expect } from '@playwright/test';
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

test('a template prints as the sheet alone, on one page, and copies with its tables', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  for (const slug of ['weekly-internship-report', 'internship-evaluation', 'mentoring-agreement']) {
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

test('the marketing product has no internship templates', async ({ request }) => {
  const headers = { 'x-forwarded-host': E2E_MARKETING_HOST, 'x-forwarded-proto': 'https' };
  expect((await request.get('/templates', { headers })).status()).toBe(404);
  expect((await request.get('/templates/mentoring-agreement', { headers })).status()).toBe(404);
  expect((await request.get('/templates/nope')).status()).toBe(404);
});
