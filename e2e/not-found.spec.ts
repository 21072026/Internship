import { test, expect } from '@playwright/test';

// EPIC E (#418): the 404 page must be localized (was hardcoded English) and
// render our own styled page rather than Next's default.
test('unknown routes render the localized 404 page with a home link', async ({ page }) => {
  const res = await page.goto('/this-route-truly-does-not-exist-xyz');
  expect(res?.status()).toBe(404);

  // Our custom page shows the big 404 and a link back home (locale-independent
  // structure; text comes from the active dictionary).
  await expect(page.getByText('404')).toBeVisible();
  // Anchored (^...$) so this matches only the page's own "Back to home" link
  // (t.notFound.backHome, EN/TR/DE) — not the PublicShell header's logo link,
  // whose aria-label "InternshipCRM — go to the home page" also contains
  // "home" and made the unanchored version of this locator resolve to 2
  // elements (strict-mode violation).
  await expect(
    page.getByRole('link', { name: /^(back to home|ana sayfaya dön|zurück zur startseite)$/i })
  ).toBeVisible();
});

// The 404 screen is a client component with its own chrome (src/app/not-found.tsx),
// so check that the page still ARRIVES complete, not only that it hydrates into it.
test('the 404 page is server-rendered with the public header and footer', async ({ request }) => {
  const res = await request.get('/this-route-truly-does-not-exist-xyz');
  expect(res.status()).toBe(404);
  // Attribute syntax occurs in markup only: the inline payload scripts carry the
  // same names as escaped JSON (`\"data-testid\":…`), which these do not match.
  const markup = await res.text();
  expect(markup).toContain('data-testid="public-header"');
  expect(markup).toContain('data-testid="public-footer"');
  expect(markup).toContain('id="main-content"');
});

// Next puts the root not-found element into EVERY route's payload. A server
// tree there cost 13 to 14 KB and a full render of the public shell per request,
// signed-in dashboards included.
test('an ordinary page does not carry the 404 page with it', async ({ request }) => {
  const html = await (await request.get('/auth/register')).text();
  const payload = [...html.matchAll(/self\.__next_f\.push\(([\s\S]*?)\)<\/script>/g)].map((m) => m[1]).join('');
  const chrome = await (await request.get('/auth/signin')).text();
  const signinPayload = [...chrome.matchAll(/self\.__next_f\.push\(([\s\S]*?)\)<\/script>/g)].map((m) => m[1]).join('');
  for (const body of [payload, signinPayload]) {
    expect(body.length, 'the payload was found').toBeGreaterThan(1000);
    expect(body).not.toContain('public-footer');
  }
});
