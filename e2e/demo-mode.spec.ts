import { test, expect } from '@playwright/test';
import { seedUser, cleanupByEmail, uniqueEmail } from './helpers/db';
import { signInAndSettle } from './helpers/auth';
import { E2E_MARKETING_HOST } from './helpers/marketingHost';

// Public demo instance (#966).
//
// The suite runs WITHOUT DEMO_MODE, which is the configuration production and
// preview use — so what these tests assert is that the whole feature is inert
// there. That is the property worth guarding: a demo banner or a /demo page
// appearing on interncrm.com would be a live incident, and the write blocklist
// firing on a real tenant would break their account settings.
//
// The demo-mode-ON behaviour is covered where it can be tested deterministically
// without a second web server:
//   - the block list is checked against the live routes by
//     `npm run check:demo-blocklist` (a renamed route is the way it really breaks);
//   - the reset script's refusals are covered by
//     infra/test/reset-demo-guard.test.sh, including the production and preview
//     database names.

test('the demo banner is absent when DEMO_MODE is off', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('demo-mode-banner')).toHaveCount(0);

  // Also on a signed-out app route, since the banner lives in the root layout
  // and would otherwise show up on every page in the product.
  await page.goto('/auth/signin');
  await expect(page.getByTestId('demo-mode-banner')).toHaveCount(0);
});

// Off the demo the shared accounts do not exist, so /demo leads to where a demo
// is: the public demo for the internship product, the request form for the
// marketing one (which has no public demo).
test('/demo leads to a demo when DEMO_MODE is off', async ({ request }) => {
  const own = await request.get('/demo', { maxRedirects: 0 });
  expect(own.status()).toBe(307);
  expect(new URL(own.headers().location).hostname).toBe('demo.interncrm.com');
  const marketing = await request.get('/de/demo', { maxRedirects: 0, headers: { 'x-forwarded-host': E2E_MARKETING_HOST } });
  expect(marketing.status()).toBe(307);
  expect(marketing.headers().location).toMatch(/\/de#demo$/);
});

// PUT /api/account and POST /api/avatar are the first entries in each half of
// the blocklist (account security, uploads). With DEMO_MODE off they must reach
// their own handlers — whatever those decide — and must never answer with the
// demo refusal, which would mean real users cannot change their password or
// upload a CV.
//
// The status is deliberately not asserted: it depends on whether the request
// context happens to hold a session (401 anonymous, 400 for a bad payload), and
// pinning it would make this fail for reasons that have nothing to do with demo
// mode. The response body is the assertion that carries the meaning.
test('account writes are not demo-blocked on a normal deployment', async ({ page }) => {
  const res = await page.request.put('/api/account', { data: { email: 'someone@example.com' } });
  expect(await res.text()).not.toContain('shared demo');
});

test('upload writes are not demo-blocked on a normal deployment', async ({ page }) => {
  const res = await page.request.post('/api/avatar', { data: {} });
  expect(await res.text()).not.toContain('shared demo');
});

// A prospect who opened the demo on a phone saw "Getting started 6/9" and nothing
// of the product. The layout marks the demo with one attribute (absent here), and
// the stylesheet does the rest, so the attribute is enough to see it work.
test('the setup list shows on a normal deployment and not on the demo', async ({ page }) => {
  const email = uniqueEmail('demo-setup-list');
  await seedUser(email, 'DemoSetup1!', 'MENTOR', 'Demo Setup');
  try {
    await signInAndSettle(page, email, 'DemoSetup1!', '/mentor');
    await expect(page.getByTestId('onboarding-checklist')).toBeVisible();
    await expect(page.locator('html')).not.toHaveAttribute('data-demo');
    await page.evaluate(() => document.documentElement.setAttribute('data-demo', ''));
    await expect(page.getByTestId('onboarding-checklist')).toBeHidden();
  } finally {
    await cleanupByEmail(email);
  }
});
