import { test, expect } from '@playwright/test';
import { E2E_MARKETING_HOST } from './helpers/marketingHost';

// The newsletter library to read without an account (src/lib/careerTips.ts).

test('the footer leads to the career tips, and one tip leads to the next', async ({ page }) => {
  await page.goto('/');
  await page.locator('footer').getByRole('link', { name: 'Career tips' }).click();
  await expect(page).toHaveURL(/\/career-tips$/);
  await expect(page.getByTestId('career-tips-index').locator('li')).toHaveCount(10);

  await page.getByRole('link', { name: 'The STAR answer, in 90 seconds' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'The STAR answer, in 90 seconds' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'If you are the mentor' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Read next' }).getByRole('link').first().click();
  await expect(page.getByRole('heading', { level: 1, name: /is not a biography/ })).toBeVisible();
  await expect(page.getByTestId('career-tips-programme').getByRole('link', { name: 'See the mentoring software' })).toHaveAttribute('href', '/solutions/mentoring-software');
});

test('a German address shows the German tip with its own title and card', async ({ page }) => {
  await page.goto('/de/career-tips/first-week-internship');
  await expect(page).toHaveTitle(/Erste Woche im Praktikum/);
  await expect(page.getByRole('heading', { level: 1, name: 'Die erste Woche im Praktikum' })).toBeVisible();
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /\/career-tips\/first-week-internship\/opengraph-image/);
  await expect(page.getByRole('link', { name: 'Alle Karriere-Tipps' })).toHaveAttribute('href', '/de/career-tips');
  const card = await page.request.get('/career-tips/first-week-internship/opengraph-image');
  expect(card.headers()['content-type']).toBe('image/png');
});

test('an unknown tip is a 404, and the marketing product has none', async ({ request }) => {
  expect((await request.get('/career-tips/no-such-tip')).status()).toBe(404);
  const headers = { 'x-forwarded-host': E2E_MARKETING_HOST, 'x-forwarded-proto': 'https' };
  for (const path of ['/career-tips', '/career-tips/interview-star']) {
    expect((await request.get(path, { headers })).status(), path).toBe(404);
  }
});
